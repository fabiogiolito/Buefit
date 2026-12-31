import "server-only";
import { and, asc, count, eq, gt, lt, sql } from "drizzle-orm";
import { db, type Db, type Tx } from "@/db";
import { rememberAddress } from "@/db/addresses";
import { randomOrderToken } from "@/db/codes";
import { balanceOf } from "@/db/credits";
import { customerBySession } from "@/db/customer-login";
import { findOrCreateCustomer, lockCustomers } from "@/db/customers";
import { isStopped } from "@/db/notices";
import { freeReference } from "@/db/orders";
import { customers, orderAttempts, orderItemComponents, orderItems, orders, orderStatusHistory, paymentMethods } from "@/db/schema";
import { isWeekly, MAX_LINES, openDays, parseEntry, resolveCart, shopData, type CartEntry, type ShopData, type ShopZone } from "@/lib/cart";
import { isDate } from "@/lib/dates";
import type { DeliveryDay } from "@/lib/delivery";
import { normalizePhone } from "@/lib/phone";
import { readActiveMenu, readCatalog } from "./catalog";
import { getDeliveryDays, lockDeliveryDate } from "./delivery";
import { readPaymentMethods, readSettings, readZones } from "./settings";
import { asksCode } from "./whatsapp";

/* Pedidos por hora. O do IP é mais alto porque os operadores móveis partilham o mesmo IP por muitos clientes. */
const LIMITS = { phone: 5, ip: 30 };

export const FIELD_LIMITS = { name: 80, address: 500, notes: 500 };

/* O que o browser envia: referências e quantidades, nunca preços. seenTotalCents é o total que o cliente
   viu e só serve para recusar o pedido se for diferente do que o servidor calcula. */
export type OrderInput = {
  key: string; // UUID de idempotência
  entries: CartEntry[];
  date: string;
  name: string;
  phone: string; // com sessão ignora-se: vale o número dela
  unconfirmed: boolean; // escolheu continuar sem confirmar o número; só conta sem sessão e quando a loja o pede
  address: string;
  zoneId: number;
  notes: string;
  methodId: number | null; // null só quando os créditos pagam tudo
  useCredits: boolean; // só conta com sessão
  seenCustomerId: string | null; // o cliente que a página mostrava (publicId); null = sem sessão
  seenTotalCents: number;
  notices: boolean; // a página mostrou a frase dos avisos por WhatsApp
};

export type Method = { id: number; name: string };

export type OrderResult =
  | { ok: true; token: string }
  | { ok: false; reason: "invalido" | "limite" | "erro" }
  | { ok: false; reason: "confirmar" } // a loja passou a pedir para confirmar o número
  | { ok: false; reason: "cliente" } // a sessão já não é a que a página mostrava
  | { ok: false; reason: "catalogo"; shop: ShopData; zones: ShopZone[] } // itens, preços ou zona mudaram
  | { ok: false; reason: "dia"; days: DeliveryDay[]; shop: ShopData } // shop.menu: o intervalo pode ter mudado
  | { ok: false; reason: "pagamento"; methods: Method[]; balanceCents: number | null }; // o método já não existe ou os créditos já não chegam; o saldo só com sessão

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
  if (raw.methodId !== null && !Number.isInteger(raw.methodId)) return null;
  if (!Array.isArray(raw.entries) || !raw.entries.length || raw.entries.length > MAX_LINES) return null;
  const entries = raw.entries.map(parseEntry).filter((e) => e !== null);
  if (entries.length !== raw.entries.length) return null;
  const seenCustomerId = typeof raw.seenCustomerId === "string" ? raw.seenCustomerId : null;
  return { key, entries, date, name, phone, address, zoneId: raw.zoneId as number, notes, unconfirmed: raw.unconfirmed === true, methodId: raw.methodId as number | null, useCredits: raw.useCredits === true, seenCustomerId, seenTotalCents: raw.seenTotalCents as number, notices: raw.notices === true };
}

const findByKey = async (source: Db | Tx, key: string) =>
  (await source.select({ token: orders.token }).from(orders).where(eq(orders.idempotencyKey, key)))[0];

const lastHour = sql`now() - interval '1 hour'`;

/* Grava um pedido da loja. Repetir a mesma chave devolve sempre o pedido já gravado.
   `sessionToken` vem do cookie, nunca do corpo do pedido. */
export async function createOrder(input: unknown, ip: string, sessionToken: string | null): Promise<OrderResult> {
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
    return await db.transaction((tx) => insertOrder(tx, order, sessionToken));
  } catch (error) {
    /* A mesma chave gravada por outro envio ao mesmo tempo: o índice único recusou este. */
    const saved = await findByKey(db, order.key);
    if (saved) return { ok: true, ...saved };
    throw error;
  }
}

async function insertOrder(tx: Tx, order: OrderInput, sessionToken: string | null): Promise<OrderResult> {
  await lockDeliveryDate(tx, order.date);
  const existing = await findByKey(tx, order.key);
  if (existing) return { ok: true, ...existing };

  await lockCustomers(tx, "partilhado"); // antes de ler a sessão: ninguém junta nem apaga este cliente até gravar
  const session = sessionToken ? await customerBySession(tx, sessionToken) : null;
  if ((session?.publicId ?? null) !== order.seenCustomerId) return { ok: false, reason: "cliente" };
  const settings = await readSettings(tx);
  if (!session && !order.unconfirmed && asksCode(settings.login)) return { ok: false, reason: "confirmar" };
  const phone = session?.phone ?? order.phone;

  /* Com sessão contam só os de clientes identificados: um estranho a encomendar com este número não bloqueia o dono dele. */
  const [recent] = await tx.select({ total: count() }).from(orders)
    .where(and(eq(orders.customerPhone, phone), gt(orders.createdAt, lastHour), session ? eq(orders.phoneVerified, true) : undefined));
  if (recent.total >= LIMITS.phone) return { ok: false, reason: "limite" };

  const shop = shopData(await readCatalog(tx), await readActiveMenu(tx, new Date()), settings.poke, session?.discountPercent); // sem sessão não há desconto, nem se diz que o número o tem
  const zones = (await readZones(tx)).map(({ id, name, feeCents }) => ({ id, name, feeCents }));
  const zone = zones.find((z) => z.id === order.zoneId);
  const { lines, missing, totals } = resolveCart(order.entries, shop);
  if (!zone || missing.length || totals.totalCents + zone.feeCents !== order.seenTotalCents) return { ok: false, reason: "catalogo", shop, zones };

  const days = await getDeliveryDays(tx);
  if (!openDays(days, order.entries.some((e) => isWeekly(e.ref)), shop.menu).some((d) => d.date === order.date)) return { ok: false, reason: "dia", days, shop };

  /* Sem método só passa quem paga tudo com créditos. Os créditos só se descontam ao confirmar. */
  const methods = (await readPaymentMethods(tx)).map(({ id, name }) => ({ id, name }));
  const balanceCents = session ? (await balanceOf(tx, session.id)).totalCents : null;
  const covered = order.useCredits && balanceCents !== null && balanceCents >= order.seenTotalCents;
  if (order.methodId === null ? methods.length && !covered : !methods.some((m) => m.id === order.methodId)) return { ok: false, reason: "pagamento", methods, balanceCents };

  let customerId = session?.id;
  if (customerId) await tx.update(customers).set({ name: order.name }).where(eq(customers.id, customerId));
  else {
    /* Sem confirmação só se preenche o que falta: a ficha mostra-se a quem entra, e um estranho podia pôr lá outra morada. */
    const found = await findOrCreateCustomer(tx, phone, order.name);
    customerId = found.id;
    if (!found.name) await tx.update(customers).set({ name: order.name }).where(eq(customers.id, customerId));
  }
  await rememberAddress(tx, customerId, { address: order.address, zoneId: zone.id }, !session);

  /* Sem sessão nunca se diz que o número pediu para parar: vê-se só ao enviar. */
  const noticesConsent = order.notices && (settings.notices.confirmed || settings.notices.onTheWay) && !(session && await isStopped(tx, phone));

  const reference = await freeReference(tx);
  const [created] = await tx.insert(orders).values({
    reference, token: randomOrderToken(reference), idempotencyKey: order.key,
    customerId, customerName: order.name, customerPhone: phone, phoneVerified: !!session, noticesConsent,
    zoneId: zone.id, zoneName: zone.name, address: order.address, notes: order.notes || null, deliveryDate: order.date, paymentMethodId: order.methodId, useCredits: !!session && order.useCredits,
    subtotalCents: totals.subtotalCents, discountCents: totals.discountCents, customerDiscountPercent: shop.discountPercent, customerDiscountCents: totals.customerDiscountCents,
    deliveryFeeCents: zone.feeCents, totalCents: totals.totalCents + zone.feeCents,
    packs: totals.packs.map(({ label, packs, quantity, savingCents }) => ({ label, packs, quantity, savingCents })),
  }).returning({ id: orders.id, token: orders.token });
  await tx.insert(orderStatusHistory).values({ orderId: created.id, toStatus: "criado" });

  const items = await tx.insert(orderItems).values(lines.map((line, position) => ({
    orderId: created.id, position, kind: line.kind, categoryId: line.categoryId, categoryName: line.categoryName,
    sizeId: line.sizeId, sizeName: line.sizeName, menuItemId: line.menuItemId, productId: line.productId,
    name: line.name, description: line.description, unitPriceCents: line.unitPriceCents, extraCents: line.extraCents, customerDiscountCents: line.customerDiscountCents, quantity: line.quantity,
  }))).returning({ id: orderItems.id, position: orderItems.position });
  const components = items.flatMap((item) => lines[item.position].components.map((component, position) => ({ orderItemId: item.id, position, ...component })));
  if (components.length) await tx.insert(orderItemComponents).values(components);

  return { ok: true, token: created.token };
}

/* O que a página pública mostra. Os ids do pedido e dos itens, que diriam quantos há, telemóvel, morada, notas, estado do pagamento e o saldo de créditos não saem desta consulta,
   e do nome sai só o primeiro. */
export async function getPublicOrder(token: string) {
  const [row] = await db.select({
    id: orders.id, reference: orders.reference, status: orders.status, firstName: sql<string>`split_part(trim(coalesce(${orders.customerName}, '')), ' ', 1)`,
    zoneName: orders.zoneName, deliveryDate: orders.deliveryDate, packs: orders.packs,
    subtotalCents: orders.subtotalCents, discountCents: orders.discountCents, manualDiscountCents: orders.manualDiscountCents, customerDiscountCents: orders.customerDiscountCents,
    deliveryFeeCents: orders.deliveryFeeCents, totalCents: orders.totalCents,
    useCredits: orders.useCredits, creditCents: orders.creditCents, dispatchedAt: orders.dispatchedAt, methodName: paymentMethods.name,
  }).from(orders).leftJoin(paymentMethods, eq(paymentMethods.id, orders.paymentMethodId)).where(eq(orders.token, token));
  if (!row) return null;
  const { id: orderId, ...order } = row;
  const items = await db.select({
    id: orderItems.id, categoryName: orderItems.categoryName, sizeName: orderItems.sizeName, name: orderItems.name, description: orderItems.description,
    unitPriceCents: orderItems.unitPriceCents, extraCents: orderItems.extraCents, customerDiscountCents: orderItems.customerDiscountCents, quantity: orderItems.quantity,
  }).from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(asc(orderItems.position), asc(orderItems.id));
  const components = await db.select({ orderItemId: orderItemComponents.orderItemId, role: orderItemComponents.role, name: orderItemComponents.name })
    .from(orderItemComponents).innerJoin(orderItems, eq(orderItems.id, orderItemComponents.orderItemId))
    .where(eq(orderItems.orderId, orderId)).orderBy(asc(orderItemComponents.orderItemId), asc(orderItemComponents.position));
  return { ...order, items: items.map(({ id, ...item }) => ({ ...item, components: components.filter((c) => c.orderItemId === id).map(({ role, name }) => ({ role, name })) })) };
}
export type PublicOrder = NonNullable<Awaited<ReturnType<typeof getPublicOrder>>>;

/* Só para o servidor. O id nunca vai para o browser de um cliente: quem o mostra confirma antes a sessão da equipa. */
export async function orderIdByToken(token: string): Promise<number | null> {
  return (await db.select({ id: orders.id }).from(orders).where(eq(orders.token, token)))[0]?.id ?? null;
}
