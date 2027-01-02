/* Ler, calcular e gravar pedidos no admin. Recebe sempre a ligação ou a transação, e corre também em
   scripts e testes: a sessão verifica-se em quem chama (páginas e server actions). */
import { and, asc, desc, eq, gte, inArray, lt, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { dueCents, isConfirmed, paidAtOn, paidByCredits, type CreditChange } from "../lib/credits.ts";
import { parseRef, resolveItem, shopData, type CartRef } from "../lib/cart.ts";
import { isDate, isDay, lisbonNow } from "../lib/dates.ts";
import {
  MAX_QUANTITY, mergeLines, orderAmounts, orderStatuses, paymentStatuses,
  type OrderAmounts, type OrderLine, type OrderStatus, type PaymentStatus,
} from "../lib/orders.ts";
import { parseEuro } from "../lib/format.ts";
import { customerDiscount } from "../lib/pricing.ts";
import type { Period, Week } from "../lib/menu.ts";
import { normalizePhone } from "../lib/phone.ts";
import { readCatalog, readSettings } from "./catalog.ts";
import { parseReference, randomReference, tokenReference } from "./codes.ts";
import { balanceOf, settleOrder, waitingBalance } from "./credits.ts";
import { customerByPhone, findOrCreateCustomer, lockCustomers } from "./customers.ts";
import { type CustomerAddress, listAddresses, rememberAddress } from "./addresses.ts";
import type { Db, Tx } from "./index.ts";
import { failedNotice, orderNotices, queueNotice } from "./notices.ts";
import { unconfirmed } from "./revenue.ts";
import * as t from "./schema.ts";
import { digitsOf, plain, plainSql } from "./search.ts";

type Source = Db | Tx;
type OrderRow = typeof t.orders.$inferSelect;

/* Versão que o formulário leu, para não gravar por cima de alterações de outra pessoa. */
const versionOf = (row: { updatedAt: Date }) => row.updatedAt.toISOString();

/* ---------- Rascunho enviado pelo browser ---------- */

export type OrderDraft = {
  /* id de um item já gravado, ref ao catálogo, ou posição em legacyCode */
  items: { id: number | null; ref?: CartRef; legacy?: number; quantity: number }[];
  legacyCode: string; // código de um pedido do site antigo, só ao criar
  deliveryDate: string;
  name: string;
  phone: string;
  zoneId: number | null;
  address: string;
  notes: string;
  internalNotes: string;
  fee: string; // como foi escrito: '4,00'
  discount: string;
  applyDiscount: boolean | null; // o desconto do cliente; a percentagem é sempre a do servidor. null = página aberta antes de isto existir: fica como está
  useCredits: boolean; // só conta ao criar; depois muda-se com setUseCredits()
};
export type DraftField = "items" | "deliveryDate" | "name" | "phone" | "zoneId" | "fee" | "discount";
export type DraftErrors = Partial<Record<DraftField, string>>;

const MAX_LINES = 200;

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
export const toId = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value > 0 && value < 2 ** 31 ? value : null);
/* As server actions são endereços públicos: nada do que chega tem o tipo garantido. */
export function parseDraft(input: unknown): OrderDraft {
  const v = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  return {
    items: (Array.isArray(v.items) ? v.items.slice(0, MAX_LINES + 1) : []).map((item) => {
      const i = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
      const legacy = typeof i.legacy === "number" ? i.legacy : undefined;
      return { id: toId(i.id), ref: parseRef(i.ref) ?? undefined, legacy, quantity: toId(i.quantity) ?? 0 };
    }),
    legacyCode: text(v.legacyCode, 2000),
    deliveryDate: text(v.deliveryDate, 10),
    name: text(v.name, 120),
    phone: text(v.phone, 40),
    zoneId: toId(v.zoneId),
    address: text(v.address, 500),
    notes: text(v.notes, 2000),
    internalNotes: text(v.internalNotes, 2000),
    fee: text(v.fee, 20),
    discount: text(v.discount, 20),
    applyDiscount: typeof v.applyDiscount === "boolean" ? v.applyDiscount : null,
    useCredits: v.useCredits === true,
  };
}

/* ---------- Calcular ---------- */

async function loadLines(db: Source, orderIds: number[]) {
  if (!orderIds.length) return new Map<number, (OrderLine & { id: number })[]>();
  const items = await db.select().from(t.orderItems).where(inArray(t.orderItems.orderId, orderIds)).orderBy(asc(t.orderItems.position), asc(t.orderItems.id));
  const components = items.length
    ? await db.select().from(t.orderItemComponents).where(inArray(t.orderItemComponents.orderItemId, items.map((i) => i.id))).orderBy(asc(t.orderItemComponents.position))
    : [];
  const byItem = Map.groupBy(components, (c) => c.orderItemId);
  return Map.groupBy(items.map((i) => ({ ...i, components: byItem.get(i.id) ?? [] })), (i) => i.orderId);
}

/* discountCents = cliente + pacotes + manual. */
const packCents = (row: OrderRow) => row.discountCents - row.customerDiscountCents - row.manualDiscountCents;

type Saved = { row: OrderRow; lines: (OrderLine & { id: number })[] };

/* Transforma o rascunho no que se vai gravar, com os preços e totais do servidor.
   A mesma função serve a pré-visualização, a edição e a criação. */
export async function resolveDraft(db: Source, draft: OrderDraft, saved: Saved | null) {
  const errors: DraftErrors = {};
  const menuItemIds = draft.items.flatMap((i) => (i.id === null && i.ref && "itemId" in i.ref ? [i.ref.itemId] : []));
  const catalog = await readCatalog(db);
  const menuItems = menuItemIds.length
    ? await db.select({ id: t.weeklyMenuItems.id, categoryId: t.weeklyMenuItems.categoryId, name: t.weeklyMenuItems.name, extraCents: t.weeklyMenuItems.extraCents, violates: t.weeklyMenuItems.violates })
      .from(t.weeklyMenuItems).innerJoin(t.weeklyMenus, eq(t.weeklyMenus.id, t.weeklyMenuItems.menuId))
      .where(and(inArray(t.weeklyMenuItems.id, menuItemIds), eq(t.weeklyMenuItems.active, true), eq(t.weeklyMenus.status, "publicado")))
    : [];
  // Como na loja, mas com os pratos de qualquer semana publicada.
  const shop = shopData(catalog, { items: menuItems }, (await readSettings(db)).poke);
  const [zone] = draft.zoneId ? await db.select().from(t.zones).where(eq(t.zones.id, draft.zoneId)) : [];

  // Só se carrega quando faz falta: lê os ficheiros do site antigo.
  const legacyItems = draft.legacyCode ? (await (await import("./legacy-import.ts")).importLegacy(db, draft.legacyCode)).lines : [];

  /* A percentagem do pedido vale sobre a de hoje; só um pedido sem desconto usa a do cliente deste número. */
  const phone = normalizePhone(draft.phone);
  const savedPercent = saved?.row.customerDiscountPercent ?? 0;
  const discountPercent = savedPercent || ((phone && (await customerByPhone(db, phone))?.discountPercent) || 0);
  const percent = draft.applyDiscount ?? savedPercent > 0 ? discountPercent : 0;
  const withDiscount = (line: OrderLine): OrderLine => ({ ...line, customerDiscountCents: customerDiscount(line, percent) });

  const seen = new Set<number>();
  const lines = draft.items.flatMap(({ id, ref, legacy, quantity }): OrderLine[] => {
    if (!quantity || quantity > MAX_QUANTITY) errors.items = `As quantidades vão de 1 a ${MAX_QUANTITY}.`;
    if (id !== null) {
      const line = saved?.lines.find((l) => l.id === id);
      if (line && !seen.has(id)) {
        seen.add(id);
        return [percent === savedPercent ? { ...line, quantity } : withDiscount({ ...line, quantity })];
      }
    } else {
      const item = legacy === undefined ? ref && resolveItem(ref, shop) : legacyItems.find((l) => l.index === legacy)?.item;
      if (item) return [withDiscount({ ...item, id: null, ref, legacy, quantity })];
    }
    errors.items = "Um dos itens já não está disponível. Remove-o e escolhe outro.";
    return [];
  });
  const merged = mergeLines(lines);
  if (!draft.items.length) errors.items = "O pedido precisa de pelo menos um item.";
  else if (draft.items.length > MAX_LINES) errors.items = "O pedido tem demasiados itens.";
  else if (merged.some((l) => l.quantity > MAX_QUANTITY)) errors.items ??= `As quantidades vão de 1 a ${MAX_QUANTITY}.`;

  const feeCents = parseEuro(draft.fee);
  const discountCents = draft.discount ? parseEuro(draft.discount) : 0;
  const amounts = orderAmounts({
    lines: merged, groups: catalog.priceGroups, discountPercent: percent, feeCents: feeCents ?? 0, manualDiscountCents: discountCents ?? 0,
    saved: saved && percent === savedPercent ? { lines: saved.lines, packDiscountCents: packCents(saved.row), packs: saved.row.packs } : null,
  });
  if (feeCents === null) errors.fee = "Escreve um valor, por exemplo 4,00.";
  if (discountCents === null) errors.discount = "Escreve um valor, por exemplo 5,00.";
  else if (!errors.items && discountCents > amounts.maxManualCents) errors.discount = "O desconto não pode passar do valor dos itens.";
  // O limite do Postgres para um inteiro fica muito acima; isto só apanha enganos absurdos.
  if (amounts.subtotalCents > 1e8) errors.items ??= "O valor do pedido é demasiado alto.";

  const erased = saved?.row.customerId === null;
  if (!phone && !erased) errors.phone = "Número inválido. Fora de Portugal, começa pelo indicativo.";
  // Os créditos descontados são do cliente a que o pedido está ligado.
  if (saved?.row.creditCents && !erased && phone && phone !== saved.row.customerPhone && (await customerByPhone(db, phone))?.id !== saved.row.customerId)
    errors.phone = "Este pedido usa créditos de outro cliente. Desliga-os antes de mudar o número.";
  if (!saved && !draft.name) errors.name = "Falta o nome.";
  if (!isDate(draft.deliveryDate) || !/^20/.test(draft.deliveryDate)) errors.deliveryDate = "Escolhe o dia de entrega.";
  if (!zone || !(zone.active || zone.id === saved?.row.zoneId)) errors.zoneId = "Escolhe a zona.";

  return { errors, lines: merged, amounts, phone, zone, discountPercent };
}

const loadSaved = async (db: Source, row: OrderRow): Promise<Saved> => ({ row, lines: (await loadLines(db, [row.id])).get(row.id) ?? [] });

export type ViewLine = Pick<OrderLine, "id" | "ref" | "legacy" | "kind" | "name" | "description" | "categoryName" | "sizeName" | "unitPriceCents" | "customerDiscountCents" | "quantity">;
export const viewLine = ({ id, ref, legacy, kind, name, description, categoryName, sizeName, unitPriceCents, customerDiscountCents, quantity }: OrderLine): ViewLine =>
  ({ id, ref, legacy, kind, name, description, categoryName, sizeName, unitPriceCents, customerDiscountCents, quantity });

export type KnownCustomer = { name: string | null; addresses: CustomerAddress[]; balanceCents: number };
/* `discountPercent` é a que a caixa do desconto aplica, esteja ou não ligada. */
export type Preview = { discountPercent: number; lines: ViewLine[]; amounts: OrderAmounts; errors: DraftErrors; customer: KnownCustomer | null; savedDate: string | null; menus: (Week & Period)[] };

/* Os menus de que vêm estes pratos, para avisar de um dia fora das datas deles. */
const menusOf = async (db: Source, menuItemIds: number[]): Promise<(Week & Period)[]> => menuItemIds.length
  ? db.selectDistinct({ year: t.weeklyMenus.year, week: t.weeklyMenus.week, startsOn: t.weeklyMenus.startsOn, endsOn: t.weeklyMenus.endsOn })
    .from(t.weeklyMenuItems).innerJoin(t.weeklyMenus, eq(t.weeklyMenus.id, t.weeklyMenuItems.menuId)).where(inArray(t.weeklyMenuItems.id, menuItemIds))
  : [];

/* O que a janela de confirmar acrescenta ao pedido: de onde veio e os menus dos pratos. */
export async function approvalDetails(db: Source, id: number) {
  const [row] = await db.select({ key: t.orders.idempotencyKey }).from(t.orders).where(eq(t.orders.id, id));
  const items = await db.select({ menuItemId: t.orderItems.menuItemId }).from(t.orderItems).where(eq(t.orderItems.orderId, id));
  return { fromShop: !!row?.key, menus: await menusOf(db, items.flatMap((i) => i.menuItemId ?? [])) };
}

/* Totais e avisos ao mexer no formulário; não grava nada. */
export async function previewDraft(db: Source, orderId: number | null, draft: OrderDraft): Promise<Preview> {
  const [row] = orderId ? await db.select().from(t.orders).where(eq(t.orders.id, orderId)) : [];
  const { errors, lines, amounts, phone, discountPercent } = await resolveDraft(db, draft, row ? await loadSaved(db, row) : null);
  // Só interessa quando o número é outro: a ficha a que o pedido vai ficar ligado.
  const customer = phone && phone !== row?.customerPhone ? await customerByPhone(db, phone) : undefined;
  const menus = await menusOf(db, lines.flatMap((l) => l.menuItemId ?? []));
  return { errors, lines: lines.map(viewLine), menus, amounts, discountPercent,
    customer: customer ? { name: customer.name, addresses: await listAddresses(db, customer.id), balanceCents: (await balanceOf(db, customer.id)).totalCents } : null,
    savedDate: row && row.status !== "cancelado" ? row.deliveryDate : null };
}

/* ---------- Gravar ---------- */

export const amountColumns = (a: OrderAmounts) => ({
  subtotalCents: a.subtotalCents,
  discountCents: a.customerDiscountCents + a.packDiscountCents + a.manualDiscountCents,
  customerDiscountPercent: a.customerDiscountPercent,
  customerDiscountCents: a.customerDiscountCents,
  manualDiscountCents: a.manualDiscountCents,
  deliveryFeeCents: a.feeCents,
  totalCents: a.totalCents,
  packs: a.packs,
});

export async function insertLine(tx: Tx, orderId: number, line: OrderLine, position: number) {
  const { components, categoryId, categoryName, kind, sizeId, sizeName, menuItemId, productId, name, description, unitPriceCents, extraCents, customerDiscountCents, quantity } = line;
  const [item] = await tx.insert(t.orderItems).values({
    orderId, position, categoryId, categoryName, kind, sizeId, sizeName, menuItemId, productId, name, description, unitPriceCents, extraCents, customerDiscountCents, quantity,
  }).returning({ id: t.orderItems.id });
  if (components.length) {
    await tx.insert(t.orderItemComponents).values(components.map(({ ingredientId, pokeOptionId, role, name, extraCents }, i) =>
      ({ orderItemId: item.id, position: i, ingredientId, pokeOptionId, role, name, extraCents })));
  }
}

/* Uma referência que nenhum pedido usa. Se dois a sortearem no mesmo instante, o índice único recusa o segundo. */
export async function freeReference(db: Source, draw = randomReference): Promise<string> {
  for (;;) {
    const reference = draw();
    if (!(await db.$count(t.orders, eq(t.orders.reference, reference)))) return reference;
  }
}

/* Um pedido registado à mão nasce confirmado, porque o dia já foi combinado com o cliente, e desconta logo os créditos.
   `token` nasce na página do formulário, já com a referência, e é único: um toque duplo devolve o pedido já criado e não desconta outra vez.
   `credits` só vem quando houve créditos descontados. */
export async function createOrder(tx: Tx, draft: OrderDraft, token: string, userId: number): Promise<{ id: number; reference: string; credits?: CreditChange } | { errors: DraftErrors }> {
  const { errors, lines, amounts, phone, zone } = await resolveDraft(tx, draft, null);
  if (Object.keys(errors).length || !phone || !zone) return { errors };
  const customer = await findOrCreateCustomer(tx, phone, draft.name);
  const [order] = await tx.insert(t.orders).values({
    reference: tokenReference(token), token, status: "confirmado", customerId: customer.id, customerName: draft.name, customerPhone: phone,
    zoneId: zone.id, zoneName: zone.name, address: draft.address, notes: draft.notes || null, internalNotes: draft.internalNotes || null,
    deliveryDate: draft.deliveryDate, useCredits: draft.useCredits, ...amountColumns(amounts),
  }).onConflictDoNothing({ target: t.orders.token }).returning();
  if (!order) return (await tx.select({ id: t.orders.id, reference: t.orders.reference }).from(t.orders).where(eq(t.orders.token, token)))[0];

  if (!customer.name) await tx.update(t.customers).set({ name: draft.name }).where(eq(t.customers.id, customer.id));
  await rememberAddress(tx, customer.id, { address: draft.address, zoneId: zone.id });
  await tx.insert(t.orderStatusHistory).values([{ orderId: order.id, toStatus: "criado", userId }, { orderId: order.id, fromStatus: "criado", toStatus: "confirmado", userId }]);
  for (const [i, line] of lines.entries()) await insertLine(tx, order.id, line, i);
  const { columns, credits } = await settleOrder(tx, order, order, true, userId);
  if (credits.afterCents) await tx.update(t.orders).set(columns).where(eq(t.orders.id, order.id));
  return { id: order.id, reference: order.reference, ...(credits.afterCents && { credits }) };
}

/* `credits` só vem quando houve créditos devolvidos. */
export type UpdateResult = { ok: true; credits?: CreditChange } | { ok: false; reason: "missing" | "conflict" } | { ok: false; reason: "invalid"; errors: DraftErrors };

const dayColumns = { routePosition: null, reminderSentAt: null, reminderUserId: null, dispatchedAt: null };

export async function updateOrder(tx: Tx, id: number, version: string, draft: OrderDraft, userId: number | null = null): Promise<UpdateResult> {
  await lockCustomers(tx, "partilhado"); // antes da linha do pedido, pela ordem de quem apaga ou junta clientes
  const [row] = await tx.select().from(t.orders).where(eq(t.orders.id, id)).for("update");
  if (!row) return { ok: false, reason: "missing" };
  if (versionOf(row) !== version) return { ok: false, reason: "conflict" };
  const saved = await loadSaved(tx, row);
  const { errors, lines, amounts, phone, zone } = await resolveDraft(tx, draft, saved);
  if (Object.keys(errors).length || !zone) return { ok: false, reason: "invalid", errors };

  const { columns, credits } = await settleOrder(tx, row, { status: row.status, useCredits: row.useCredits, totalCents: amounts.totalCents }, false, userId);
  const name = draft.name || null;
  // Um pedido de um cliente apagado nunca volta a ter dados pessoais, venha o que vier do browser.
  const erased = row.customerId === null || !phone;
  const customerId = erased ? null : phone === row.customerPhone ? row.customerId : (await findOrCreateCustomer(tx, phone, name)).id;
  if (customerId && customerId !== row.customerId) await rememberAddress(tx, customerId, { address: draft.address, zoneId: zone.id }, true);
  await tx.update(t.orders).set({
    ...(erased ? {} : {
      customerId, customerName: name, customerPhone: phone,
      address: draft.address, notes: draft.notes || null, internalNotes: draft.internalNotes || null,
      ...(phone !== row.customerPhone && { phoneVerified: null, noticesConsent: false }), // o número novo foi escrito pela equipa
    }),
    zoneId: zone.id, zoneName: zone.id === row.zoneId ? row.zoneName : zone.name,
    deliveryDate: draft.deliveryDate,
    ...(draft.deliveryDate !== row.deliveryDate && { ...dayColumns }), // são de cada dia
    ...amountColumns(amounts), ...columns,
  }).where(eq(t.orders.id, id));

  const kept = lines.flatMap((l) => (l.id === null ? [] : [l.id]));
  await tx.delete(t.orderItems).where(and(eq(t.orderItems.orderId, id), kept.length ? notInArray(t.orderItems.id, kept) : undefined));
  for (const [position, line] of lines.entries()) {
    if (line.id === null) await insertLine(tx, id, line, position);
    else await tx.update(t.orderItems).set({ position, quantity: line.quantity, customerDiscountCents: line.customerDiscountCents }).where(eq(t.orderItems.id, line.id));
  }
  return { ok: true, ...(credits.beforeCents !== credits.afterCents && { credits }) };
}

/* `notice`: há um aviso automático ao cliente por sair.
   `previousVersion` deixa o formulário aberto acompanhar a mudança sem dar por conflito,
   mas só se tinha exatamente essa versão. */
export type StatusResult =
  | { ok: true; from: OrderStatus; to: OrderStatus; paymentStatus: PaymentStatus; credits: CreditChange; notice: boolean; day?: DayChange; previousVersion: string; version: string }
  | { ok: false; current: OrderStatus | null; dayChanged?: true };
export type DayChange = { from: string; to: string };

/* Muda o estado só se ainda for `from`. Anular é a mesma função ao contrário.
   Ao confirmar descontam-se os créditos pedidos; ao cancelar ou voltar a criado devolvem-se.
   `day` muda também o dia de entrega, só se ainda for `day.from`; quem chama já tem lockDeliveryDate() do dia novo. */
export async function changeStatus(db: Source, id: number, from: OrderStatus, to: OrderStatus, userId: number | null, day?: DayChange): Promise<StatusResult> {
  return db.transaction(async (tx) => {
    await lockCustomers(tx, "partilhado"); // antes da linha do pedido
    const [before] = await tx.select().from(t.orders).where(eq(t.orders.id, id)).for("update");
    if (!before || before.status !== from || from === to) return { ok: false, current: before?.status ?? null };
    if (day && before.deliveryDate !== day.from) return { ok: false, current: before.status, dayChanged: true };
    const { columns, credits } = await settleOrder(tx, before, { status: to, useCredits: before.useCredits, totalCents: before.totalCents }, !isConfirmed(from) && isConfirmed(to), userId);
    const [after] = await tx.update(t.orders).set({
      status: to, ...columns,
      ...(day && day.to !== day.from && { deliveryDate: day.to, ...dayColumns }), // são de cada dia
    }).where(and(eq(t.orders.id, id), eq(t.orders.status, from))).returning();
    await tx.insert(t.orderStatusHistory).values({ orderId: id, fromStatus: from, toStatus: to, userId });
    // Repor um cancelado não é confirmar, e um pedido já entregue não precisa de confirmação.
    const notice = !isConfirmed(from) && from !== "cancelado" && isConfirmed(to) && to !== "entregue" && await queueNotice(tx, after, "confirmado");
    return { ok: true, from, to, paymentStatus: after.paymentStatus, credits, notice, ...(day && { day }), previousVersion: versionOf(before), version: versionOf(after) };
  });
}

/* Devolve um pedido cancelado (ou entregue) ao estado que tinha antes, lido do histórico. */
export async function restoreOrder(db: Source, id: number, userId: number, status: "cancelado" | "entregue" = "cancelado"): Promise<StatusResult> {
  const [last] = await db.select({ from: t.orderStatusHistory.fromStatus }).from(t.orderStatusHistory)
    .where(and(eq(t.orderStatusHistory.orderId, id), eq(t.orderStatusHistory.toStatus, status)))
    .orderBy(desc(t.orderStatusHistory.id)).limit(1);
  return changeStatus(db, id, status, last?.from ?? (status === "entregue" ? "confirmado" : "criado"), userId);
}

/* receivedCents só serve para desfazer uma cobrança: repõe o que já estava recebido antes dela. */
export type PaymentPatch = { methodId?: number | null; status?: PaymentStatus; paidOn?: string; receivedCents?: number };

/* Só o campo que mudou, para duas pessoas não desfazerem o que a outra escolheu. "Pago" regista como recebido tudo o que
   os créditos não cobrem; deixar de estar pago põe-no a zero. null se não existir ou não for possível. */
export async function savePayment(db: Source, id: number, patch: PaymentPatch): Promise<{ previousVersion: string; version: string } | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(t.orders).where(eq(t.orders.id, id)).for("update");
    if (!row) return null;
    const status = patch.status ?? row.paymentStatus;
    const day = patch.paidOn ?? lisbonNow().date;
    const paidAt = status !== "pago" ? null : row.paidAt && !patch.paidOn ? row.paidAt : paidAtOn(day);
    const [paid, wasPaid] = [status === "pago", row.paymentStatus === "pago"];
    const toCollect = row.totalCents - row.creditCents;
    if (wasPaid && !paid && (paidByCredits(row) || (patch.receivedCents ?? 0) >= Math.max(1, toCollect))) return null;
    const receivedCents = paid === wasPaid ? row.receivedCents : paid ? toCollect : patch.receivedCents ?? 0;
    const [after] = await tx.update(t.orders)
      .set({ paymentStatus: status, paidAt, receivedCents, paymentMethodId: patch.methodId === undefined ? row.paymentMethodId : patch.methodId })
      .where(eq(t.orders.id, id)).returning();
    return { previousVersion: versionOf(row), version: versionOf(after) };
  });
}

/* ---------- Ler ---------- */

export async function getOrder(db: Source, id: number) {
  const [row] = await db.select().from(t.orders).where(eq(t.orders.id, id));
  if (!row) return null;
  const { lines } = await loadSaved(db, row);
  const [customer] = row.customerId ? await db.select({ companyName: t.customers.companyName }).from(t.customers).where(eq(t.customers.id, row.customerId)) : [];
  const history = await db.select({ id: t.orderStatusHistory.id, from: t.orderStatusHistory.fromStatus, to: t.orderStatusHistory.toStatus, at: t.orderStatusHistory.createdAt, by: t.users.name })
    .from(t.orderStatusHistory).leftJoin(t.users, eq(t.users.id, t.orderStatusHistory.userId))
    .where(eq(t.orderStatusHistory.orderId, id)).orderBy(desc(t.orderStatusHistory.id));
  return {
    id: row.id, reference: row.reference, token: row.token, version: versionOf(row), status: row.status, createdAt: row.createdAt,
    paymentStatus: row.paymentStatus, paymentMethodId: row.paymentMethodId, paidOn: row.paidAt && lisbonNow(row.paidAt).date,
    erased: row.customerId === null, customerId: row.customerId, companyName: customer?.companyName ?? null, name: row.customerName ?? "", phone: row.customerPhone ?? "", phoneVerified: row.phoneVerified,
    zoneId: row.zoneId, zoneName: row.zoneName, address: row.address, notes: row.notes ?? "", internalNotes: row.internalNotes ?? "",
    deliveryDate: row.deliveryDate, dispatchedAt: row.dispatchedAt, lines: lines.map(viewLine),
    amounts: {
      subtotalCents: row.subtotalCents, customerDiscountPercent: row.customerDiscountPercent, customerDiscountCents: row.customerDiscountCents, packDiscountCents: packCents(row), manualDiscountCents: row.manualDiscountCents,
      feeCents: row.deliveryFeeCents, totalCents: row.totalCents, packs: row.packs,
    } satisfies OrderAmounts,
    discountPercent: row.customerDiscountPercent || ((row.customerPhone && (await customerByPhone(db, row.customerPhone))?.discountPercent) || 0), // como em resolveDraft()
    totalCents: row.totalCents, useCredits: row.useCredits, creditCents: row.creditCents, tradeCreditCents: row.tradeCreditCents, receivedCents: row.receivedCents, dueCents: dueCents(row),
    balanceCents: row.customerId === null ? 0 : (await balanceOf(db, row.customerId)).totalCents,
    history, notices: await orderNotices(db, row),
  };
}
export type OrderView = NonNullable<Awaited<ReturnType<typeof getOrder>>>;

export const PAGE_SIZE = 50;
export const BOARD_LIMIT = 200; // pedidos no kanban, que não tem páginas
export type OrderFilters = {
  board: boolean; // em kanban só contam `day`, a pesquisa, o pagamento e a zona
  day: string | "todos" | null; // a entrega do kanban; null abre a próxima
  view: "proximos" | "anteriores" | "cancelados";
  search: string;
  status: OrderStatus | null;
  payment: PaymentStatus | null;
  zoneId: number | null;
  from: string | null;
  to: string | null;
  alert: "por-confirmar" | "por-fechar" | "avisos-falhados" | null;
  page: number;
};

/* Lê os filtros do URL; o que não se percebe é como se não estivesse lá. */
export function parseFilters(params: Record<string, string | string[] | undefined>): OrderFilters {
  const get = (key: string) => [params[key]].flat()[0]?.trim().slice(0, 100) ?? "";
  const one = <T extends string>(key: string, options: readonly T[]) => options.find((o) => o === get(key)) ?? null;
  const day = (key: string) => (isDate(get(key)) && /^20/.test(get(key)) ? get(key) : null);
  return {
    board: get("modo") === "kanban",
    day: get("dia") === "todos" || isDay(get("dia")) ? get("dia") : null,
    view: one("vista", ["proximos", "anteriores", "cancelados"]) ?? "proximos",
    search: get("q"),
    status: one("estado", orderStatuses.filter((s) => s !== "cancelado")),
    payment: one("pagamento", paymentStatuses),
    zoneId: toId(Number(get("zona"))),
    from: day("de"), to: day("ate"),
    alert: one("aviso", ["por-confirmar", "por-fechar", "avisos-falhados"]),
    page: Math.min(toId(Number(get("pagina"))) ?? 1, 1e6),
  };
}

const { orders, customers } = t;
/* A referência encontra-se com ou sem '#', em maiúsculas ou minúsculas. Os algarismos são também o número antigo, que é o id e está
   em mensagens já enviadas, e o telemóvel a partir de 3. Com '#' é sempre um pedido; o resto é nome ou empresa, e 'Sandra' pode ser as duas coisas. */
function searchCondition(search: string): SQL {
  const digits = digitsOf(search.replace(/^#/, ""));
  const reference = parseReference(search);
  const found: SQL[] = [];
  if (reference) found.push(eq(orders.reference, reference));
  if (digits && digits.length <= 9) found.push(eq(orders.id, Number(digits)));
  if (!search.startsWith("#")) {
    if (!digits) {
      const name = plainSql(sql`coalesce(${orders.customerName}, '') || ' ' || coalesce(${customers.name}, '') || ' ' || coalesce(${customers.companyName}, '')`);
      found.push(and(...plain(search).split(/\s+/).map((word) => sql`strpos(${name}, ${word}) > 0`))!);
    } else if (digits.length >= 3) found.push(sql`strpos(${orders.customerPhone}, ${digits}) > 0`);
  }
  return or(...found) ?? sql`false`;
}

const leftOpen = (today: string) => and(lt(orders.deliveryDate, today), notInArray(orders.status, ["entregue", "cancelado"]));

export async function listOrders(db: Source, filters: OrderFilters, today: string) {
  const { board, day, search, alert, from, to, view } = filters;
  const where: (SQL | undefined)[] = [
    filters.payment ? eq(orders.paymentStatus, filters.payment) : undefined,
    filters.zoneId ? eq(orders.zoneId, filters.zoneId) : undefined,
  ];
  if (!board) where.push(from ? gte(orders.deliveryDate, from) : undefined, to ? lte(orders.deliveryDate, to) : undefined);
  let newestFirst = false;
  if (board) {
    where.push(ne(orders.status, "cancelado"), day && day !== "todos" ? eq(orders.deliveryDate, day) : gte(orders.deliveryDate, today), search ? searchCondition(search) : undefined);
  } else if (search) {
    where.push(searchCondition(search)); // em todos os pedidos, cancelados incluídos
    newestFirst = true;
  } else if (alert) {
    where.push({ "por-fechar": leftOpen(today), "por-confirmar": unconfirmed, "avisos-falhados": failedNotice(today) }[alert]);
  } else if (view === "cancelados") {
    where.push(eq(orders.status, "cancelado"));
    newestFirst = true;
  } else {
    where.push(ne(orders.status, "cancelado"));
    if (!from && !to) where.push(view === "anteriores" ? lt(orders.deliveryDate, today) : gte(orders.deliveryDate, today));
    newestFirst = view === "anteriores" && !from && !to;
  }
  if (!board && filters.status && (search || view !== "cancelados")) where.push(eq(orders.status, filters.status));

  const rows = await db.select({
    id: orders.id, reference: orders.reference, status: orders.status, paymentStatus: orders.paymentStatus, createdAt: orders.createdAt, deliveryDate: orders.deliveryDate,
    erased: sql<boolean>`${orders.customerId} is null`, name: sql<string | null>`coalesce(${orders.customerName}, ${customers.name})`, companyName: customers.companyName, phone: orders.customerPhone, phoneVerified: orders.phoneVerified,
    zoneName: orders.zoneName, address: orders.address, totalCents: orders.totalCents,
    useCredits: orders.useCredits, creditCents: orders.creditCents, receivedCents: orders.receivedCents, balanceCents: waitingBalance,
    dayCount: sql<number>`(count(*) over (partition by ${orders.deliveryDate}))::int`, // do dia inteiro, não só desta página
    total: sql<number>`(count(*) over ())::int`,
  }).from(orders).leftJoin(customers, eq(customers.id, orders.customerId)).where(and(...where))
    .orderBy(newestFirst ? desc(orders.deliveryDate) : asc(orders.deliveryDate), asc(orders.id))
    .limit(board ? BOARD_LIMIT : PAGE_SIZE).offset(board ? 0 : (filters.page - 1) * PAGE_SIZE);

  const items = rows.length
    ? await db.select({ orderId: t.orderItems.orderId, kind: t.orderItems.kind, name: t.orderItems.name, description: t.orderItems.description, sizeName: t.orderItems.sizeName, quantity: t.orderItems.quantity })
      .from(t.orderItems).where(inArray(t.orderItems.orderId, rows.map((r) => r.id))).orderBy(asc(t.orderItems.position), asc(t.orderItems.id))
    : [];
  const byOrder = Map.groupBy(items, (i) => i.orderId);
  return { total: rows[0]?.total ?? 0, orders: rows.map((row) => ({ ...row, items: byOrder.get(row.id) ?? [] })) };
}
export type ListedOrder = Awaited<ReturnType<typeof listOrders>>["orders"][number];

/* Contagens dos avisos no topo da lista. */
export async function orderAlerts(db: Source, today: string) {
  const [row] = await db.select({
    unconfirmed: sql<number>`(count(*) filter (where ${unconfirmed}))::int`,
    leftOpen: sql<number>`(count(*) filter (where ${leftOpen(today)}))::int`,
  }).from(orders);
  return { ...row, failedNotices: await db.$count(orders, failedNotice(today)) };
}

/* Tudo o que há para produzir num dia. `part` diz se um componente de poke é o tipo, a base ou um ingrediente. */
export async function kitchenOrders(db: Source, date: string) {
  const rows = await db.select({ id: orders.id, reference: orders.reference, status: orders.status, notes: orders.notes, internalNotes: orders.internalNotes }).from(orders)
    .where(and(eq(orders.deliveryDate, date), ne(orders.status, "cancelado"))).orderBy(asc(orders.id));
  const lines = await loadLines(db, rows.map((r) => r.id));
  const kinds = new Map((await db.select({ id: t.pokeOptions.id, kind: t.pokeOptions.kind }).from(t.pokeOptions)).map((o) => [o.id, o.kind]));
  const parts = { tipo: "Tipos", base: "Bases", ingrediente: "Ingredientes" };
  return rows.map((row) => ({
    ...row,
    items: (lines.get(row.id) ?? []).map((line) => ({
      ...line, components: line.components.map((c) => ({ ...c, part: parts[kinds.get(c.pokeOptionId ?? 0) ?? "ingrediente"] })),
    })),
  }));
}
