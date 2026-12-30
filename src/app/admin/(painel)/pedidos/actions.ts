"use server";

import { and, asc, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/db";
import { setUseCredits } from "@/db/credits";
import { importLegacy } from "@/db/legacy-import";
import {
  changeStatus, createOrder, getOrder, parseDraft, previewDraft, restoreOrder, savePayment, toId, updateOrder, viewLine,
  type DraftErrors, type OrderView, type PaymentPatch, type StatusResult,
} from "@/db/orders";
import { paymentMethods, weeklyMenuItems, weeklyMenus } from "@/db/schema";
import type { CreditChange } from "@/lib/credits";
import { isDate } from "@/lib/dates";
import { dayWarning, orderStatuses, paymentStatuses, type MenuItem, type OrderStatus } from "@/lib/orders";
import { menuDayWarning } from "@/lib/menu";
import { requireUser } from "@/server/auth";
import { getDeliveryDays, lockDeliveryDate } from "@/server/delivery";

/* refresh() volta a ler a página aberta, também quando outra pessoa já tinha mudado o pedido. */

export async function setStatus(id: number, from: OrderStatus, to: OrderStatus): Promise<StatusResult> {
  const user = await requireUser();
  if (!toId(id) || !orderStatuses.includes(from) || !orderStatuses.includes(to)) return { ok: false, current: null };
  const result = await changeStatus(db, id, from, to, user.id);
  refresh();
  return result;
}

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
  if (!result.ok) return result;
  refresh();
  const order = await getOrder(db, id);
  return order ? { ok: true, order, credits: result.credits } : { ok: false, reason: "missing" };
}

export async function create(token: string, input: unknown): Promise<{ id: number; reference: string } | { errors: DraftErrors }> {
  const user = await requireUser();
  if (typeof token !== "string" || !/^[\w-]{22}$/.test(token)) return { errors: { items: "Recarrega a página e tenta outra vez." } };
  const draft = parseDraft(input);
  const result = await db.transaction(async (tx) => {
    await lockDeliveryDate(tx, draft.deliveryDate);
    return createOrder(tx, draft, token, user.id);
  });
  if ("id" in result) refresh();
  return result;
}
