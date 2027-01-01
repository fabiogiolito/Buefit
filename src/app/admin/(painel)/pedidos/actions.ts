"use server";

import { and, asc, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { after } from "next/server";
import { db } from "@/db";
import { isOrderToken } from "@/db/codes";
import { setUseCredits } from "@/db/credits";
import { importLegacy } from "@/db/legacy-import";
import {
  approvalDetails, BOARD_LIMIT, changeStatus, createOrder, getOrder, parseDraft, previewDraft, restoreOrder, savePayment, toId, updateOrder, viewLine,
  type DayChange, type DraftErrors, type OrderView, type PaymentPatch, type StatusResult,
} from "@/db/orders";
import { retryNotice } from "@/db/notices";
import { paymentMethods, weeklyMenuItems, weeklyMenus } from "@/db/schema";
import type { CreditChange } from "@/lib/credits";
import { isDate, isDay } from "@/lib/dates";
import { dayWarning, missedDiscount, orderStatuses, paymentStatuses, type MenuItem, type OrderStatus } from "@/lib/orders";
import { menuDayWarning } from "@/lib/menu";
import { requireUser } from "@/server/auth";
import { getDeliveryDays, lockDeliveryDate } from "@/server/delivery";
import { moveOrders, type Move } from "@/server/move-orders";
import { noticesLive, scheduleNotices, sendDueNotices } from "@/server/notices";
import { orderMessage, type OrderMessage } from "./message";

/* refresh() volta a ler a página aberta, também quando outra pessoa já tinha mudado o pedido. */

/* `day` muda também o dia de entrega. Um pedido que fica confirmado traz a mensagem para o cliente; null se não houver a quem a enviar. */
export async function setStatus(id: number, from: OrderStatus, to: OrderStatus, day?: DayChange): Promise<StatusResult & { message?: OrderMessage | null }> {
  const user = await requireUser();
  if (!toId(id) || !orderStatuses.includes(from) || !orderStatuses.includes(to)) return { ok: false, current: null };
  if (day !== undefined && !(isDay(day?.from) && isDay(day.to))) return { ok: false, current: null };
  const result = !day ? await changeStatus(db, id, from, to, user.id) : await db.transaction(async (tx) => {
    await lockDeliveryDate(tx, day.to); // a loja espera, para contar bem os lugares
    return changeStatus(tx, id, from, to, user.id, { from: day.from, to: day.to });
  });
  refresh();
  if (!result.ok) return result;
  if (result.notice) scheduleNotices();
  const order = await getOrder(db, id);
  // Um aviso simulado não chega a ninguém: a equipa continua a enviar a mensagem à mão.
  return { ...result, notice: result.notice && noticesLive(), message: order && await orderMessage(order) };
}

/* ---------- Mover todos ---------- */

/* null se o que chegou não for válido. */
const isMove = (ids: number[], from: OrderStatus, to: OrderStatus) =>
  Array.isArray(ids) && ids.length > 0 && ids.length <= BOARD_LIMIT && ids.every(toId) && new Set(ids).size === ids.length
  && [from, to].every((s) => orderStatuses.includes(s) && s !== "cancelado") && from !== to;
/* Um aviso simulado não chega a ninguém: para a equipa, é como se não houvesse. */
const shownMove = (move: Move): Move => ({ ...move, notices: noticesLive() ? move.notices : 0 });

/* O que vai acontecer, sem gravar nada. */
export async function previewMove(ids: number[], from: OrderStatus, to: OrderStatus): Promise<Move | null> {
  const user = await requireUser();
  return isMove(ids, from, to) ? shownMove(await moveOrders(db, { ids, from, to, userId: user.id, mode: "verificar" })) : null;
}

/* Volta a verificar tudo. */
export async function moveAll(ids: number[], from: OrderStatus, to: OrderStatus): Promise<Move | null> {
  const user = await requireUser();
  if (!isMove(ids, from, to)) return null;
  const move = await moveOrders(db, { ids, from, to, userId: user.id, mode: "mover" });
  if (move.notices) scheduleNotices();
  refresh();
  return shownMove(move);
}

/* Com os estados trocados e só com os ids que passaram. */
export async function undoMove(ids: number[], from: OrderStatus, to: OrderStatus): Promise<Move | null> {
  const user = await requireUser();
  if (!isMove(ids, from, to)) return null;
  const move = await moveOrders(db, { ids, from, to, userId: user.id, mode: "anular" });
  if (move.notices) scheduleNotices();
  refresh();
  return shownMove(move);
}

/* Sem espera: quem carrega aqui já decidiu. false = o aviso já não está falhado. */
export async function resendNotice(id: number): Promise<boolean> {
  await requireUser();
  const queued = !!toId(id) && await retryNotice(db, id);
  if (queued) after(() => sendDueNotices());
  refresh();
  return queued;
}

/* O que a janela de confirmar mostra, lido na hora em que se abre. */
export async function approvalInfo(id: number) {
  await requireUser();
  const order = toId(id) && await getOrder(db, id);
  if (!order) return null;
  const { reference, status, deliveryDate, erased, name, phone, phoneVerified, useCredits, totalCents, creditCents, receivedCents, balanceCents } = order;
  const [details, days, message] = await Promise.all([approvalDetails(db, id), getDeliveryDays(), orderMessage(order)]);
  return { id, reference, status, deliveryDate, erased, name, phone, phoneVerified, useCredits, totalCents, creditCents, receivedCents, balanceCents, missedPercent: missedDiscount(order), ...details, days, message };
}
export type ApprovalInfo = NonNullable<Awaited<ReturnType<typeof approvalInfo>>>;

export async function restore(id: number): Promise<StatusResult> {
  const user = await requireUser();
  if (!toId(id)) return { ok: false, current: null };
  const result = await restoreOrder(db, id, user.id);
  refresh();
  return result;
}

export async function setPayment(id: number, input: PaymentPatch) {
  await requireUser();
  if (!toId(id) || typeof input !== "object" || input === null) return null;
  const patch: PaymentPatch = {};
  if (input.status !== undefined) {
    if (!paymentStatuses.includes(input.status)) return null;
    patch.status = input.status;
  }
  if (input.paidOn !== undefined) {
    if (typeof input.paidOn !== "string" || !isDate(input.paidOn) || !input.paidOn.startsWith("20")) return null;
    patch.paidOn = input.paidOn;
  }
  if (input.methodId !== undefined) {
    if (input.methodId !== null) {
      if (!toId(input.methodId)) return null;
      const [method] = await db.select().from(paymentMethods).where(and(eq(paymentMethods.id, input.methodId), eq(paymentMethods.active, true)));
      if (!method) return null;
    }
    patch.methodId = input.methodId;
  }
  if (input.receivedCents !== undefined) {
    if (!Number.isInteger(input.receivedCents) || input.receivedCents < 0) return null;
    patch.receivedCents = input.receivedCents;
  }
  const result = await savePayment(db, id, patch);
  refresh();
  return result;
}

/* Ligar também serve "Usar mais créditos". */
export async function setCredits(id: number, use: boolean) {
  const user = await requireUser();
  if (!toId(id)) return null;
  const result = await db.transaction((tx) => setUseCredits(tx, id, use === true, user.id));
  refresh();
  return result;
}

/* Pratos de outra semana publicada, para a gaveta de itens. */
export async function menuItems(menuId: number): Promise<MenuItem[]> {
  await requireUser();
  if (!toId(menuId)) return [];
  return db.select({ id: weeklyMenuItems.id, categoryId: weeklyMenuItems.categoryId, name: weeklyMenuItems.name, extraCents: weeklyMenuItems.extraCents })
    .from(weeklyMenuItems).innerJoin(weeklyMenus, eq(weeklyMenus.id, weeklyMenuItems.menuId))
    .where(and(eq(weeklyMenus.id, menuId), eq(weeklyMenus.status, "publicado"), eq(weeklyMenuItems.active, true)))
    .orderBy(asc(weeklyMenuItems.position), asc(weeklyMenuItems.id));
}

export async function preview(orderId: number | null, input: unknown) {
  await requireUser();
  const draft = parseDraft(input);
  const { savedDate, menus, ...result } = await previewDraft(db, toId(orderId), draft);
  const date = draft.deliveryDate;
  const warnings = isDate(date) ? [dayWarning(date, await getDeliveryDays(), savedDate), menuDayWarning(date, menus)].filter(Boolean) : [];
  return { ...result, dayWarning: warnings.join(" ") || null };
}

/* Lê um link ou código do site antigo para pré-preencher um pedido novo. Não grava nada. */
export async function readLegacy(input: string) {
  await requireUser();
  const { lines, ...rest } = await importLegacy(db, typeof input === "string" ? input.slice(0, 3000) : "");
  return { ...rest, lines: lines.map(({ index, quantity, item }) => viewLine({ ...item, id: null, legacy: index, quantity })) };
}
export type LegacyRead = Awaited<ReturnType<typeof readLegacy>>;

export type SaveResult = { ok: true; order: OrderView; credits?: CreditChange } | { ok: false; reason: "missing" | "conflict" } | { ok: false; reason: "invalid"; errors: DraftErrors };

export async function save(id: number, version: string, input: unknown): Promise<SaveResult> {
  const user = await requireUser();
  if (!toId(id)) return { ok: false, reason: "missing" };
  const draft = parseDraft(input);
  const result = await db.transaction(async (tx) => {
    // Um pedido da loja para o mesmo dia espera por este, para contar bem a capacidade.
    await lockDeliveryDate(tx, draft.deliveryDate);
    return updateOrder(tx, id, version, draft, user.id);
  });
  refresh();
  if (!result.ok) return result;
  const order = await getOrder(db, id);
  return order ? { ok: true, order, credits: result.credits } : { ok: false, reason: "missing" };
}

export async function create(token: string, input: unknown): ReturnType<typeof createOrder> {
  const user = await requireUser();
  if (typeof token !== "string" || !isOrderToken(token)) return { errors: { items: "Recarrega a página e tenta outra vez." } };
  const draft = parseDraft(input);
  const result = await db.transaction(async (tx) => {
    await lockDeliveryDate(tx, draft.deliveryDate);
    return createOrder(tx, draft, token, user.id);
  });
  if ("id" in result) refresh();
  return result;
}
