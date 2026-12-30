/* Agenda de entregas: ler a semana e o dia, ordenar a rota, entregar, cobrar e registar lembretes.
   Recebe sempre a ligação ou a transação; a sessão verifica-se em quem chama. */
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { awaitsDelivery, daysLosingDelivery, deliveryList, type DeliveryPlan } from "../lib/delivery.ts";
import type { CreditChange } from "../lib/credits.ts";
import type { OrderStatus, PaymentStatus } from "../lib/orders.ts";
import { inRoute, isMeal, routeGroups, routeStatuses } from "../lib/route.ts";
import { addDays, lisbonNow } from "../lib/dates.ts";
import type { Db, Tx } from "./index.ts";
import { waitingBalance } from "./credits.ts";
import { countNotified, dispatchNotices, queueNotice } from "./notices.ts";
import { changeStatus, restoreOrder, savePayment } from "./orders.ts";
import * as t from "./schema.ts";

type Source = Db | Tx;
const { orders, customers, users } = t;
/* Num pedido de um cliente apagado, o telemóvel vem a null e não há contactos a mostrar. */
const customerName = sql<string>`case when ${orders.customerId} is null then 'Cliente apagado' else coalesce(${orders.customerName}, ${customers.name}, '') end`;
/* A ordem e o lembrete não fazem parte do formulário do pedido: não mudam a versão, para não dar um falso conflito. */
const sameVersion = { updatedAt: sql`${orders.updatedAt}` };

/* ---------- Disponibilidade ---------- */

export async function readPlan(db: Source, from: string, to?: string): Promise<DeliveryPlan | null> {
  const [rules] = await db.select().from(t.deliveryRules);
  if (!rules) return null;
  const exceptions = await db.select().from(t.deliveryExceptions)
    .where(and(gte(t.deliveryExceptions.date, from), to ? lte(t.deliveryExceptions.date, to) : undefined)).orderBy(asc(t.deliveryExceptions.date));
  const { weekdays, dailyCapacity, minDays, cutoffTime, horizonDays } = rules;
  return { rules: { weekdays, dailyCapacity, minDays, cutoffTime: cutoffTime.slice(0, 5), horizonDays }, exceptions };
}

/* Pedidos dos dias que ficam sem entregas ao passar de `before` para `after`, agrupados por dia. */
export async function ordersLosingDelivery(db: Source, before: DeliveryPlan, after: DeliveryPlan, today: string) {
  const rows = await db.select({ id: orders.id, reference: orders.reference, deliveryDate: orders.deliveryDate, status: orders.status, name: customerName, phone: orders.customerPhone, zoneName: orders.zoneName })
    .from(orders).leftJoin(customers, eq(customers.id, orders.customerId))
    .where(and(gte(orders.deliveryDate, today), ne(orders.status, "arquivado"))).orderBy(asc(orders.id));
  return daysLosingDelivery(before, after, rows, today)
    .map((date) => ({ date, orders: rows.filter((o) => o.deliveryDate === date && awaitsDelivery(o.status)) }));
}
export type AffectedDay = Awaited<ReturnType<typeof ordersLosingDelivery>>[number];

/* ---------- Ler ---------- */

/* Pedidos não arquivados entre duas datas, com o número de marmitas de cada um. */
export async function weekOrders(db: Source, from: string, to: string) {
  const rows = await db.select({
    id: orders.id, date: orders.deliveryDate, status: orders.status, zoneId: orders.zoneId, zoneName: orders.zoneName, reminded: sql<boolean>`${orders.reminderSentAt} is not null`,
  }).from(orders).where(and(gte(orders.deliveryDate, from), lte(orders.deliveryDate, to), ne(orders.status, "arquivado"))).orderBy(asc(orders.id));
  const items = rows.length
    ? await db.select({ orderId: t.orderItems.orderId, kind: t.orderItems.kind, quantity: t.orderItems.quantity }).from(t.orderItems).where(inArray(t.orderItems.orderId, rows.map((r) => r.id)))
    : [];
  const byOrder = Map.groupBy(items.filter((i) => isMeal(i.kind)), (i) => i.orderId);
  return rows.map((row) => ({ ...row, meals: (byOrder.get(row.id) ?? []).reduce((sum, i) => sum + i.quantity, 0) }));
}

/* As entregas que se podem escolher na cozinha e nas compras. `chosen` é o dia pedido no endereço, que pode estar fora da lista. */
export async function readDeliveries(db: Source, today: string, chosen: string | null = null) {
  const last = addDays(today, 365);
  const outside = chosen && (chosen < today || chosen > last);
  const [plan, orders, others] = await Promise.all([
    readPlan(db, outside && chosen < today ? chosen : today), weekOrders(db, today, last), outside ? weekOrders(db, chosen, chosen) : [],
  ]);
  return deliveryList(plan, [...orders, ...others], today, chosen);
}

/* Tudo o que há para entregar num dia. Os criados também vêm: quem mostra separa-os. */
export async function dayOrders(db: Source, date: string) {
  const rows = await db.select({
    id: orders.id, reference: orders.reference, token: orders.token, status: orders.status, name: customerName, phone: orders.customerPhone, phoneVerified: orders.phoneVerified,
    zoneId: orders.zoneId, zoneName: orders.zoneName, address: orders.address, notes: orders.notes, internalNotes: orders.internalNotes, routePosition: orders.routePosition,
    totalCents: orders.totalCents, useCredits: orders.useCredits, creditCents: orders.creditCents, receivedCents: orders.receivedCents, balanceCents: waitingBalance,
    paymentStatus: orders.paymentStatus, paymentMethodId: orders.paymentMethodId, methodName: t.paymentMethods.name, paidAt: orders.paidAt,
    reminderSentAt: orders.reminderSentAt, reminderBy: users.name, dispatchedAt: orders.dispatchedAt,
    customerId: orders.customerId, noticesConsent: orders.noticesConsent, idempotencyKey: orders.idempotencyKey, deliveryDate: orders.deliveryDate,
  }).from(orders).leftJoin(customers, eq(customers.id, orders.customerId))
    .leftJoin(t.paymentMethods, eq(t.paymentMethods.id, orders.paymentMethodId)).leftJoin(users, eq(users.id, orders.reminderUserId))
    .where(and(eq(orders.deliveryDate, date), ne(orders.status, "arquivado"))).orderBy(asc(orders.id));
  const items = rows.length
    ? await db.select({ orderId: t.orderItems.orderId, kind: t.orderItems.kind, categoryName: t.orderItems.categoryName, sizeName: t.orderItems.sizeName, quantity: t.orderItems.quantity })
      .from(t.orderItems).where(inArray(t.orderItems.orderId, rows.map((r) => r.id))).orderBy(asc(t.orderItems.position), asc(t.orderItems.id))
    : [];
  const byOrder = Map.groupBy(items, (i) => i.orderId);
  const notices = await dispatchNotices(db, rows.map((row) => ({ ...row, customerPhone: row.phone })));
  return rows.map((row) => ({ ...row, items: byOrder.get(row.id) ?? [], notice: notices.get(row.id)! }));
}

export const readAllZones = (db: Source) => db.select({ id: t.zones.id, name: t.zones.name }).from(t.zones).orderBy(asc(t.zones.position), asc(t.zones.id));

/* ---------- Gravar ---------- */

/* Grava 1 a n pela ordem de `ids`. Ignora os que já não são desta rota e põe no fim os que faltarem na lista. */
export async function saveRoute(db: Source, date: string, ids: number[]) {
  await db.transaction(async (tx) => {
    const rows = await tx.select({ id: orders.id, zoneId: orders.zoneId, zoneName: orders.zoneName, routePosition: orders.routePosition }).from(orders)
      .where(and(eq(orders.deliveryDate, date), inArray(orders.status, [...routeStatuses]))).orderBy(asc(orders.id)).for("update");
    const saved = new Map(rows.map((r) => [r.id, r.routePosition]));
    const current = routeGroups(rows, await readAllZones(tx)).flatMap((g) => g.orders.map((o) => o.id));
    const next = [...new Set([...ids.filter((id) => saved.has(id)), ...current])];
    for (const [i, id] of next.entries())
      if (saved.get(id) !== i + 1) await tx.update(orders).set({ routePosition: i + 1, ...sameVersion }).where(eq(orders.id, id));
  });
}

/* `credits` só vem quando houve créditos descontados ou devolvidos. */
export type DeliveryChange = { ok: true; credits?: CreditChange } | { ok: false; current: OrderStatus | null };

/* Repetir não faz nada: o histórico só ganha uma linha quando o estado muda mesmo. */
export async function setDelivered(db: Source, id: number, delivered: boolean, userId: number): Promise<DeliveryChange> {
  const [row] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, id));
  const status = row?.status ?? null;
  if (!status || !inRoute(status)) return { ok: false, current: status };
  if ((status === "entregue") === delivered) return { ok: true };
  const result = delivered ? await changeStatus(db, id, status, "entregue", userId) : await restoreOrder(db, id, userId, "entregue");
  // Dois toques ao mesmo tempo: o segundo encontra o trabalho feito.
  if (!result.ok && result.current && inRoute(result.current) && (result.current === "entregue") === delivered) return { ok: true };
  if (!result.ok) return result;
  const { credits } = result;
  return { ok: true, ...(credits.beforeCents !== credits.afterCents && { credits }) };
}

export type PreviousPayment = { status: PaymentStatus; hadMethod: boolean; receivedCents: number };

/* Marca como pago hoje. `previous` serve para desfazer; vem a null se outra pessoa já o tinha cobrado. */
export async function markPaid(db: Source, id: number, methodId: number | null): Promise<{ ok: true; previous: PreviousPayment | null } | { ok: false; reason: "estado" | "metodo" }> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(orders).where(eq(orders.id, id)).for("update");
    if (!row || !inRoute(row.status)) return { ok: false, reason: "estado" };
    if (row.paymentStatus === "pago") return { ok: true, previous: null };
    if (!row.paymentMethodId) {
      const [method] = methodId ? await tx.select().from(t.paymentMethods).where(and(eq(t.paymentMethods.id, methodId), eq(t.paymentMethods.active, true))) : [];
      if (!method) return { ok: false, reason: "metodo" };
    }
    await savePayment(tx, id, { status: "pago", ...(!row.paymentMethodId && { methodId }) });
    return { ok: true, previous: { status: row.paymentStatus, hadMethod: row.paymentMethodId !== null, receivedCents: row.receivedCents } };
  });
}

export type Dispatched = { ids: number[]; notices: number; notified: number };

/* Marca ou desmarca "a caminho", só no próprio dia e em pedidos da rota por entregar. Ignora os que já estão como se pede.
   `ids`: os que mudaram. `notices`: os clientes que vão ser avisados. `notified`, ao desmarcar: os que já tinham sido. */
export async function setDispatched(db: Source, ids: number[], date: string, on: boolean, now = new Date()): Promise<Dispatched> {
  if (!ids.length || date !== lisbonNow(now).date) return { ids: [], notices: 0, notified: 0 };
  return db.transaction(async (tx) => {
    const found = await tx.select({ id: orders.id }).from(orders).where(and(
      inArray(orders.id, ids), eq(orders.deliveryDate, date), inArray(orders.status, routeStatuses.filter((s) => s !== "entregue")), on ? isNull(orders.dispatchedAt) : isNotNull(orders.dispatchedAt),
    )).orderBy(asc(orders.id)).for("update");
    if (!found.length) return { ids: [], notices: 0, notified: 0 };
    const rows = await tx.update(orders).set({ dispatchedAt: on ? now : null, ...sameVersion }).where(inArray(orders.id, found.map((o) => o.id))).returning();
    let queued = 0;
    if (on) for (const row of rows.sort((a, b) => a.id - b.id)) if (await queueNotice(tx, row, "a_caminho", now)) queued++;
    return { ids: found.map((o) => o.id), notices: queued, notified: on ? 0 : await countNotified(tx, rows, now) };
  });
}

/* Regista quem abriu o lembrete e quando. false = o pedido já não espera por ele. */
export async function markReminder(db: Source, id: number, userId: number, now = new Date()): Promise<boolean> {
  const rows = await db.update(orders).set({ reminderSentAt: now, reminderUserId: userId, ...sameVersion })
    .where(and(eq(orders.id, id), isNotNull(orders.customerPhone), inArray(orders.status, routeStatuses.filter((s) => s !== "entregue")), gte(orders.deliveryDate, lisbonNow(now).date))).returning({ id: orders.id });
  return rows.length > 0;
}

export async function clearReminder(db: Source, id: number) {
  await db.update(orders).set({ reminderSentAt: null, reminderUserId: null, ...sameVersion }).where(eq(orders.id, id));
}
