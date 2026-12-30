import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, count, eq, gt, lt, sql } from "drizzle-orm";
import { db, type Db, type Tx } from "@/db";
import { findOrCreateCustomer } from "@/db/customers";
import { customers, orderAttempts, orderItemComponents, orderItems, orders, orderStatusHistory } from "@/db/schema";
import { isWeekly, MAX_LINES, openDays, parseEntry, resolveCart, shopData, type CartEntry, type ShopData, type ShopZone } from "@/lib/cart";
import { isDate, lisbonNow } from "@/lib/dates";
import type { DeliveryDay } from "@/lib/delivery";
import { normalizePhone } from "@/lib/phone";
import { readActiveMenu, readCatalog } from "./catalog";
import { getDeliveryDays, lockDeliveryDate } from "./delivery";
import { readSettings, readZones } from "./settings";

/* Pedidos por hora. O do IP é mais alto porque os operadores móveis partilham o mesmo IP por muitos clientes. */
const LIMITS = { phone: 5, ip: 30 };

export const FIELD_LIMITS = { name: 80, address: 200, notes: 500 };

/* O que o browser envia: referências e quantidades, nunca preços. seenTotalCents é o total que o cliente
   viu e só serve para recusar o pedido se for diferente do que o servidor calcula. */
export type OrderInput = {
  key: string; // UUID de idempotência
  entries: CartEntry[];
  date: string;
  name: string;
  phone: string;
  address: string;
  zoneId: number;
  notes: string;
  useCredits: boolean; // pedido do cliente; a resposta nunca diz se há saldo
  seenTotalCents: number;
};

export type OrderResult =
  | { ok: true; token: string; id: number }
  | { ok: false; reason: "invalido" | "limite" | "erro" }
  | { ok: false; reason: "catalogo"; shop: ShopData; zones: ShopZone[] } // itens, preços ou zona mudaram
  | { ok: false; reason: "dia"; days: DeliveryDay[]; shop: ShopData }; // shop.menu: o intervalo pode ter mudado

function parseOrder(input: unknown): OrderInput | null {
  if (typeof input !== "object" || input === null) return null;
  const raw = input as Record<string, unknown>;
  const text = (value: unknown, max: number) => (typeof value === "string" && value.trim().length <= max && !value.includes("\0") ? value.trim() : null);
  const key = typeof raw.key === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(raw.key) ? raw.key : null;
  const name = text(raw.name, FIELD_LIMITS.name);
  const address = text(raw.address, FIELD_LIMITS.address);
  const notes = text(raw.notes, FIELD_LIMITS.notes);
  const phone = typeof raw.phone === "string" ? normalizePhone(raw.phone.slice(0, 40)) : null;
  const date = typeof raw.date === "string" && isDate(raw.date) ? raw.date : null;
  if (!key || !name || !address || notes === null || !phone || !date) return null;
  if (!Number.isInteger(raw.zoneId) || !Number.isInteger(raw.seenTotalCents)) return null;
  if (!Array.isArray(raw.entries) || !raw.entries.length || raw.entries.length > MAX_LINES) return null;
  const entries = raw.entries.map(parseEntry).filter((e) => e !== null);
  if (entries.length !== raw.entries.length) return null;
  return { key, entries, date, name, phone, address, zoneId: raw.zoneId as number, notes, useCredits: raw.useCredits === true, seenTotalCents: raw.seenTotalCents as number };
}

const findByKey = async (source: Db | Tx, key: string) =>
  (await source.select({ id: orders.id, token: orders.token }).from(orders).where(eq(orders.idempotencyKey, key)))[0];

const lastHour = sql`now() - interval '1 hour'`;

/* Grava um pedido da loja. Repetir a mesma chave devolve sempre o pedido já gravado. */
export async function createOrder(input: unknown, ip: string): Promise<OrderResult> {
  const order = parseOrder(input);
  if (!order) return { ok: false, reason: "invalido" };

  const existing = await findByKey(db, order.key);
  if (existing) return { ok: true, ...existing };

  /* Fora da transação, para a tentativa contar mesmo quando o pedido é recusado. */
  await db.delete(orderAttempts).where(lt(orderAttempts.createdAt, sql`now() - interval '1 day'`));
  await db.insert(orderAttempts).values({ ip });
  const [attempts] = await db.select({ total: count() }).from(orderAttempts).where(and(eq(orderAttempts.ip, ip), gt(orderAttempts.createdAt, lastHour)));
  if (attempts.total > LIMITS.ip) return { ok: false, reason: "limite" };

  try {
    return await db.transaction((tx) => insertOrder(tx, order));
  } catch (error) {
    /* A mesma chave gravada por outro envio ao mesmo tempo: o índice único recusou este. */
    const saved = await findByKey(db, order.key);
    if (saved) return { ok: true, ...saved };
    throw error;
  }
}

async function insertOrder(tx: Tx, order: OrderInput): Promise<OrderResult> {
  await lockDeliveryDate(tx, order.date);
  const existing = await findByKey(tx, order.key);
  if (existing) return { ok: true, ...existing };

  const [recent] = await tx.select({ total: count() }).from(orders).where(and(eq(orders.customerPhone, order.phone), gt(orders.createdAt, lastHour)));
  if (recent.total >= LIMITS.phone) return { ok: false, reason: "limite" };

  const shop = shopData(await readCatalog(tx), await readActiveMenu(tx, lisbonNow().date), (await readSettings(tx)).poke);
  const zones = (await readZones(tx)).map(({ id, name, feeCents }) => ({ id, name, feeCents }));
  const zone = zones.find((z) => z.id === order.zoneId);
  const { lines, missing, totals } = resolveCart(order.entries, shop);
  if (!zone || missing.length || totals.totalCents + zone.feeCents !== order.seenTotalCents) return { ok: false, reason: "catalogo", shop, zones };

  const days = await getDeliveryDays(tx);
  if (!openDays(days, order.entries.some((e) => isWeekly(e.ref)), shop.menu).some((d) => d.date === order.date)) return { ok: false, reason: "dia", days, shop };

  const customer = await findOrCreateCustomer(tx, order.phone, { name: order.name, zoneId: zone.id, address: order.address });
  await tx.update(customers).set({ name: order.name, lastZoneId: zone.id, lastAddress: order.address }).where(eq(customers.id, customer.id));

  const [created] = await tx.insert(orders).values({
    token: randomBytes(16).toString("base64url"), idempotencyKey: order.key,
    customerId: customer.id, customerName: order.name, customerPhone: order.phone,
    zoneId: zone.id, zoneName: zone.name, address: order.address, notes: order.notes || null, deliveryDate: order.date, useCredits: order.useCredits,
    subtotalCents: totals.subtotalCents, discountCents: totals.discountCents, deliveryFeeCents: zone.feeCents, totalCents: totals.totalCents + zone.feeCents,
    packs: totals.packs.map(({ label, packs, quantity, savingCents }) => ({ label, packs, quantity, savingCents })),
  }).returning({ id: orders.id, token: orders.token });
  await tx.insert(orderStatusHistory).values({ orderId: created.id, toStatus: "criado" });

  const items = await tx.insert(orderItems).values(lines.map((line, position) => ({
    orderId: created.id, position, kind: line.kind, categoryId: line.categoryId, categoryName: line.categoryName,
    sizeId: line.sizeId, sizeName: line.sizeName, menuItemId: line.menuItemId, productId: line.productId,
    name: line.name, description: line.description, unitPriceCents: line.unitPriceCents, extraCents: line.extraCents, quantity: line.quantity,
  }))).returning({ id: orderItems.id, position: orderItems.position });
  const components = items.flatMap((item) => lines[item.position].components.map((component, position) => ({ orderItemId: item.id, position, ...component })));
  if (components.length) await tx.insert(orderItemComponents).values(components);

  return { ok: true, ...created };
}

/* O que a página pública mostra. Telemóvel, morada, notas, pagamento e o saldo de créditos não saem desta consulta,
   e do nome sai só o primeiro. */
export async function getPublicOrder(token: string) {
  const [order] = await db.select({
    id: orders.id, status: orders.status, firstName: sql<string>`split_part(trim(coalesce(${orders.customerName}, '')), ' ', 1)`,
    zoneName: orders.zoneName, deliveryDate: orders.deliveryDate, packs: orders.packs,
    subtotalCents: orders.subtotalCents, discountCents: orders.discountCents, manualDiscountCents: orders.manualDiscountCents, deliveryFeeCents: orders.deliveryFeeCents, totalCents: orders.totalCents,
    useCredits: orders.useCredits, creditCents: orders.creditCents,
  }).from(orders).where(eq(orders.token, token));
  if (!order) return null;
  const items = await db.select({
    id: orderItems.id, categoryName: orderItems.categoryName, sizeName: orderItems.sizeName, name: orderItems.name, description: orderItems.description,
    unitPriceCents: orderItems.unitPriceCents, extraCents: orderItems.extraCents, quantity: orderItems.quantity,
  }).from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.position), asc(orderItems.id));
  const components = await db.select({ orderItemId: orderItemComponents.orderItemId, role: orderItemComponents.role, name: orderItemComponents.name })
    .from(orderItemComponents).innerJoin(orderItems, eq(orderItems.id, orderItemComponents.orderItemId))
    .where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItemComponents.orderItemId), asc(orderItemComponents.position));
  return { ...order, items: items.map((item) => ({ ...item, components: components.filter((c) => c.orderItemId === item.id) })) };
}
export type PublicOrder = NonNullable<Awaited<ReturnType<typeof getPublicOrder>>>;

export async function orderExists(token: string) {
  return (await db.select({ id: orders.id }).from(orders).where(eq(orders.token, token))).length > 0;
}
