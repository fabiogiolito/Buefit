/* Clientes: encontrar pelo telemóvel, listar, editar, juntar e apagar. A sessão verifica-se em quem chama. */
import { randomBytes } from "node:crypto";
import { asc, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import type { OrderStatus } from "../lib/orders.ts";
import { digitsOf, plain, plainSql } from "./search.ts";
import type { Db, Tx } from "./index.ts";
import { customerNotices } from "./notices.ts";
import { neverReceived, num, revenueOrders, rows } from "./revenue.ts";
import * as t from "./schema.ts";

type Source = Db | Tx;
export type CustomerRow = typeof t.customers.$inferSelect;

/* Quem liga um pedido a um cliente partilha este fecho; juntar e apagar esperam por todos e ficam sozinhos.
   Assim nenhum pedido novo se liga a um registo que está a desaparecer. Pede-se antes de bloquear qualquer linha. */
export const lockCustomers = (tx: Tx, mode: "partilhado" | "exclusivo") =>
  tx.execute(mode === "exclusivo" ? sql`select pg_advisory_xact_lock(hashtext('buefit:clientes'))` : sql`select pg_advisory_xact_lock_shared(hashtext('buefit:clientes'))`);

/* O cliente deste telemóvel. O número de um registo que foi junto a outro dá o que ficou. */
export async function customerByPhone(db: Source, phone: string): Promise<CustomerRow | undefined> {
  const [found] = await db.select().from(t.customers).where(eq(t.customers.phone, phone));
  return found?.mergedIntoId ? (await db.select().from(t.customers).where(eq(t.customers.id, found.mergedIntoId)))[0] : found;
}

/* O mesmo, criado se não existir. Serve a loja e os pedidos criados à mão; uma ficha que já existe não muda aqui. */
export async function findOrCreateCustomer(tx: Tx, phone: string, details: { name: string | null; zoneId: number | null; address: string }): Promise<CustomerRow> {
  await lockCustomers(tx, "partilhado");
  const [created] = await tx.insert(t.customers)
    .values({ phone, name: details.name, lastZoneId: details.zoneId, lastAddress: details.address || null })
    .onConflictDoNothing().returning();
  return created ?? (await customerByPhone(tx, phone))!;
}

/* Criado pela equipa. Se o número já for de alguém, devolve essa ficha tal como está. */
export async function createCustomer(tx: Tx, { zoneId, address, ...fields }: CustomerEdit): Promise<{ id: number; created: boolean }> {
  await lockCustomers(tx, "partilhado");
  const [created] = await tx.insert(t.customers).values({ ...fields, lastZoneId: zoneId, lastAddress: address }).onConflictDoNothing({ target: t.customers.phone }).returning({ id: t.customers.id });
  return created ? { ...created, created: true } : { id: (await customerByPhone(tx, fields.phone))!.id, created: false };
}

/* ---------- Lista ---------- */

export const CUSTOMERS_PAGE = 50;
export const customerSorts = ["encomendas", "valor", "frequencia", "ultima"] as const;
export type CustomerSort = (typeof customerSorts)[number];
export type CustomerFilters = { search: string; sort: CustomerSort; ascending: boolean; only: "inativos" | null; credits: boolean; discount: boolean; zoneId: number | null; page: number };

/* Lê os filtros do URL; o que não se percebe é como se não estivesse lá. */
export function parseCustomerFilters(params: Record<string, string | string[] | undefined>): CustomerFilters {
  const get = (key: string) => [params[key]].flat()[0]?.trim().slice(0, 100) ?? "";
  const id = (key: string) => { const n = Number(get(key)); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : null; };
  return {
    search: get("q"), sort: customerSorts.find((s) => s === get("ordem")) ?? "ultima", ascending: get("sentido") === "asc",
    // `filtro=creditos` é de antes de os créditos se poderem juntar aos inativos, que usam o mesmo parâmetro.
    only: get("filtro") === "inativos" ? "inativos" : null, credits: get("filtro") === "creditos" || get("creditos") === "sim",
    discount: get("desconto") === "sim", zoneId: id("zona"), page: Math.min(id("pagina") ?? 1, 1e6),
  };
}

/* A lista fechada de colunas por onde se pode ordenar. Quem não tem valor fica no fim nos dois sentidos. */
const sortColumns: Record<CustomerSort, SQL> = {
  encomendas: sql`orders`, valor: sql`"totalCents"`, frequencia: sql`"everyDays"`, ultima: sql`"lastDate"`,
};

export type CustomerStats = {
  id: number; name: string | null; phone: string; companyName: string | null; discountPercent: number;
  orders: number; totalCents: number; paidCents: number; prepaidCents: number; dueCents: number; tradeCents: number; // ver Measures, em revenue.ts
  balanceCents: number; tradeBalanceCents: number; // créditos por usar, e a parte que é de trocas
  firstDate: string | null; lastDate: string | null;
  everyDays: number | null; // média de dias entre entregas; null com menos de dois dias
  daysSince: number | null; // desde a última entrega; negativo se for futura
  inactive: boolean;
  waiting: number; // pedidos criados e nunca recebidos
};

/* Só os registos que ficaram; os que foram juntos a outros não aparecem. */
const customerStats = (today: string, inactiveDays: number, where?: SQL) => sql`
  select s.*, coalesce("daysSince" > ${inactiveDays}::int, false) as inactive from (
    select c.id, c.name, c.phone, c.company_name as "companyName", c.discount_percent as "discountPercent", ${num(sql`count(o.id)`)} as orders,
      ${num(sql`sum(o.revenue_cents)`)} as "totalCents", ${num(sql`sum(o.paid_cents)`)} as "paidCents",
      ${num(sql`sum(o.prepaid_cents)`)} as "prepaidCents", ${num(sql`sum(o.due_cents)`)} as "dueCents", ${num(sql`sum(o.trade_credit_cents)`)} as "tradeCents",
      -- Num select à parte: com um join, os movimentos multiplicavam os totais.
      (select ${num(sql`sum(m.amount_cents)`)} from credit_movements m where m.customer_id = c.id) as "balanceCents",
      (select ${num(sql`sum(m.amount_cents)`)} from credit_movements m where m.customer_id = c.id and m.source = 'troca') as "tradeBalanceCents",
      min(o.delivery_date) as "firstDate", max(o.delivery_date) as "lastDate",
      (max(o.delivery_date) - min(o.delivery_date))::float8 / nullif(count(distinct o.delivery_date) - 1, 0) as "everyDays",
      ${today}::date - max(o.delivery_date) as "daysSince",
      (select count(*)::int from ${t.orders} where ${t.orders.customerId} = c.id and ${neverReceived}) as waiting
    from customers c left join (${revenueOrders()}) o on o.customer_id = c.id
    where c.merged_into_id is null${where ? sql` and ${where}` : sql``} group by c.id) s`;

/* Só algarismos é telemóvel, incluindo os antigos de registos juntos; o resto é nome ou empresa, por qualquer ordem. */
function searchCondition(search: string): SQL | undefined {
  if (!search) return undefined;
  const digits = digitsOf(search);
  if (digits) return sql`exists (select 1 from customers a where (a.id = c.id or a.merged_into_id = c.id) and strpos(a.phone, ${digits}) > 0)`;
  return sql`(${sql.join(plain(search).split(/\s+/).map((word) => sql`strpos(${plainSql(sql`coalesce(c.name, '') || ' ' || coalesce(c.company_name, '')`)}, ${word}) > 0`), sql` and `)})`;
}

export async function listCustomers(db: Source, filters: CustomerFilters, today: string, inactiveDays: number) {
  const conditions = [searchCondition(filters.search), filters.zoneId ? sql`c.last_zone_id = ${filters.zoneId}` : undefined, filters.discount ? sql`c.discount_percent > 0` : undefined].filter((c) => c !== undefined);
  const found = sql`with s as (select * from (${customerStats(today, inactiveDays, conditions.length ? sql.join(conditions, sql` and `) : undefined)}) x ${filters.credits ? sql`where "balanceCents" > 0` : sql``})`;
  const [counts] = await rows<{ all: number; inactive: number }>(db, sql`${found} select count(*)::int as all, (count(*) filter (where inactive))::int as inactive from s`);
  const customers = await rows<CustomerStats>(db, sql`${found} select * from s ${filters.only === "inativos" ? sql`where inactive` : sql``}
    order by ${sortColumns[filters.sort]} ${filters.ascending ? sql`asc` : sql`desc`} nulls last, id limit ${CUSTOMERS_PAGE} offset ${(filters.page - 1) * CUSTOMERS_PAGE}`);
  return { counts, customers };
}

/* ---------- Perfil ---------- */

type Favourite = { name: string; quantity: number };

/* `mergedInto` diz para onde ir quando o registo foi junto a outro. */
export async function getCustomer(db: Source, id: number, today: string, inactiveDays: number) {
  const [row] = await db.select().from(t.customers).where(eq(t.customers.id, id));
  if (!row) return null;
  if (row.mergedIntoId) return { mergedInto: row.mergedIntoId };

  const [stats] = await rows<CustomerStats>(db, customerStats(today, inactiveDays, sql`c.id = ${id}`));
  const [login] = await rows<{ sessions: number }>(db, sql`select count(*)::int as sessions from customer_sessions where customer_id = ${id} and expires_at > now()`);
  const oldPhones = await db.select({ phone: t.customers.phone }).from(t.customers).where(eq(t.customers.mergedIntoId, id)).orderBy(asc(t.customers.id));
  const orders = await db.select({
    id: t.orders.id, reference: t.orders.reference, deliveryDate: t.orders.deliveryDate, status: t.orders.status, paymentStatus: t.orders.paymentStatus, totalCents: t.orders.totalCents,
    creditCents: t.orders.creditCents, receivedCents: t.orders.receivedCents,
  }).from(t.orders).where(eq(t.orders.customerId, id)).orderBy(desc(t.orders.deliveryDate), desc(t.orders.id));
  const items = orders.length
    ? await db.select({ orderId: t.orderItems.orderId, kind: t.orderItems.kind, name: t.orderItems.name, description: t.orderItems.description, sizeName: t.orderItems.sizeName, quantity: t.orderItems.quantity })
      .from(t.orderItems).where(inArray(t.orderItems.orderId, orders.map((o) => o.id))).orderBy(asc(t.orderItems.position), asc(t.orderItems.id))
    : [];
  const byOrder = Map.groupBy(items, (i) => i.orderId);

  /* Pelo nome, para um prato que volta noutra semana, ou um ingrediente das marmitas e dos pokes, contar junto. */
  const top = (source: SQL) => rows<Favourite>(db, sql`
    select (array_agg(x.name order by o.delivery_date desc, o.id desc))[1] as name, ${num(sql`sum(x.quantity)`)} as quantity
    from (${revenueOrders()}) o join (${source}) x on x.order_id = o.id where o.customer_id = ${id}
    group by lower(trim(x.name)) order by quantity desc, name limit 5`);
  const dishes = await top(sql`select order_id, name, quantity from order_items`);
  const ingredients = await top(sql`select i.order_id, c.name, i.quantity from order_items i join order_item_components c on c.order_item_id = i.id
    left join poke_options p on p.id = c.poke_option_id where i.kind = 'propria' or coalesce(p.kind::text, lower(c.role)) = 'ingrediente'`);

  return {
    mergedInto: null, ...stats, version: row.updatedAt.toISOString(), lastLoginAt: row.lastLoginAt, accessCodeAt: row.accessCodeAt, sessions: login.sessions,
    zoneId: row.lastZoneId, address: row.lastAddress ?? "", notes: row.notes ?? "", oldPhones: oldPhones.map((p) => p.phone),
    notices: await customerNotices(db, [row.phone, ...oldPhones.map((p) => p.phone)]),
    dishes, ingredients, history: orders.map((order) => ({ ...order, items: byOrder.get(order.id) ?? [] })),
  };
}
export type CustomerView = Extract<NonNullable<Awaited<ReturnType<typeof getCustomer>>>, { mergedInto: null }>;

/* ---------- Editar ---------- */

const noCode = { accessCodeHash: null, accessCodeAt: null };

export type CustomerEdit = { name: string | null; phone: string; address: string | null; zoneId: number | null; notes: string | null; companyName: string | null; discountPercent: number };
export type EditResult = { ok: true } | { ok: false; reason: "missing" | "conflict" } | { ok: false; reason: "phone"; other: { id: number; name: string | null } };

/* Não altera pedidos já feitos. Mudar o número termina as sessões na loja e anula o código de cliente: foram dados a quem tem o antigo. Um telemóvel de outro cliente não se grava: devolve-se esse cliente, para juntar os dois. */
export async function updateCustomer(tx: Tx, id: number, version: string, edit: CustomerEdit): Promise<EditResult> {
  await lockCustomers(tx, "exclusivo"); // ninguém cria um cliente com o telemóvel novo entre verificar e gravar
  const [row] = await tx.select().from(t.customers).where(eq(t.customers.id, id)).for("update");
  if (!row || row.mergedIntoId) return { ok: false, reason: "missing" };
  if (row.updatedAt.toISOString() !== version) return { ok: false, reason: "conflict" };

  const owner = edit.phone === row.phone ? undefined : await customerByPhone(tx, edit.phone);
  if (owner && owner.id !== id) return { ok: false, reason: "phone", other: { id: owner.id, name: owner.name } };
  // Passar a usar o número de um registo que já foi junto a este: os dois números trocam de lugar.
  if (owner) await tx.delete(t.customers).where(eq(t.customers.phone, edit.phone));
  const { zoneId, address, ...fields } = edit;
  await tx.update(t.customers).set({ ...fields, lastZoneId: zoneId, lastAddress: address, ...(edit.phone !== row.phone && noCode) }).where(eq(t.customers.id, id));
  if (owner) await tx.insert(t.customers).values({ phone: row.phone, mergedIntoId: id });
  if (edit.phone !== row.phone) await tx.delete(t.customerSessions).where(eq(t.customerSessions.customerId, id));
  return { ok: true };
}

/* ---------- Juntar ---------- */

/* Os pedidos, os créditos e as sessões na loja de `removeId` passam para `keepId`, que só recebe do outro o que lhe falta, código de cliente incluído. O desconto é o do registo que fica, mesmo que seja zero. O registo antigo fica
   sem dados, apenas para o telemóvel continuar a ser reconhecido. Devolve quantos pedidos mudaram, ou null. */
export async function mergeCustomers(tx: Tx, keepId: number, removeId: number): Promise<number | null> {
  if (keepId === removeId) return null;
  await lockCustomers(tx, "exclusivo");
  const found = await tx.select().from(t.customers).where(inArray(t.customers.id, [keepId, removeId])).orderBy(asc(t.customers.id)).for("update");
  const keep = found.find((c) => c.id === keepId);
  const remove = found.find((c) => c.id === removeId);
  if (!keep || !remove || keep.mergedIntoId || remove.mergedIntoId) return null;

  const moved = await tx.update(t.orders).set({ customerId: keepId }).where(eq(t.orders.customerId, removeId)).returning({ id: t.orders.id });
  await tx.update(t.creditMovements).set({ customerId: keepId }).where(eq(t.creditMovements.customerId, removeId));
  await tx.update(t.customerSessions).set({ customerId: keepId }).where(eq(t.customerSessions.customerId, removeId));
  // Primeiro o que sai: o código de cliente não pode estar nos dois ao mesmo tempo.
  await tx.update(t.customers).set({ mergedIntoId: keepId, name: null, notes: null, lastAddress: null, lastZoneId: null, lastLoginAt: null, companyName: null, discountPercent: 0, ...noCode })
    .where(or(eq(t.customers.id, removeId), eq(t.customers.mergedIntoId, removeId)));
  await tx.update(t.customers).set({
    ...(!keep.accessCodeHash && { accessCodeHash: remove.accessCodeHash, accessCodeAt: remove.accessCodeAt }),
    lastLoginAt: [keep.lastLoginAt, remove.lastLoginAt].reduce((a, b) => (a && b ? (a > b ? a : b) : a ?? b)),
    name: keep.name || remove.name, companyName: keep.companyName || remove.companyName, lastAddress: keep.lastAddress || remove.lastAddress, lastZoneId: keep.lastZoneId ?? remove.lastZoneId,
    notes: [...new Set([keep.notes, remove.notes].filter(Boolean))].join("\n\n") || null,
  }).where(eq(t.customers.id, keepId));
  return moved.length;
}

/* ---------- Apagar dados pessoais ---------- */

const undelivered = (status: OrderStatus) => status !== "arquivado" && status !== "entregue";
export type EraseResult = { ok: true } | { ok: false; reason: "missing" } | { ok: false; reason: "undelivered"; orderIds: number[] };

/* Apaga o cliente, os registos que lhe foram juntos e os dados pessoais em todos os pedidos dele. Ficam o número, o dia,
   a zona, os itens, os valores, o método e os estados, por isso as estatísticas não mudam. Os movimentos de créditos
   ficam sem cliente e sem motivo, e o saldo perde-se. O link público muda, e o antigo
   deixa de funcionar. As sessões na loja saem com o registo, por `on delete cascade`, e apagam-se os códigos pedidos para os números dele, incluindo os que usou em pedidos, e as respostas aos avisos. As outras tabelas não têm dados de clientes: o histórico guarda só quem da equipa mudou o estado, e
   `order_attempts` guarda IP sem ligação ao pedido e apaga-se ao fim de um dia. */
export async function eraseCustomer(tx: Tx, id: number): Promise<EraseResult> {
  await lockCustomers(tx, "exclusivo");
  const [customer] = await tx.select().from(t.customers).where(eq(t.customers.id, id)).for("update");
  if (!customer || customer.mergedIntoId) return { ok: false, reason: "missing" };
  const orders = await tx.select({ id: t.orders.id, status: t.orders.status, phone: t.orders.customerPhone }).from(t.orders).where(eq(t.orders.customerId, id)).orderBy(asc(t.orders.id)).for("update");
  const open = orders.filter((o) => undelivered(o.status)).map((o) => o.id);
  if (open.length) return { ok: false, reason: "undelivered", orderIds: open };

  const mine = or(eq(t.customers.id, id), eq(t.customers.mergedIntoId, id));
  const known = await tx.select({ phone: t.customers.phone }).from(t.customers).where(mine);
  const phones = [...new Set([...known, ...orders].flatMap((r) => r.phone ?? []))];
  for (const order of orders) {
    await tx.update(t.orders).set({
      customerId: null, customerName: null, customerPhone: null, phoneVerified: null, noticesConsent: false, address: "", notes: null, internalNotes: null,
      token: randomBytes(16).toString("base64url"), idempotencyKey: null, // repetir o envio antigo devolvia o link novo
    }).where(eq(t.orders.id, order.id));
  }
  await tx.update(t.creditMovements).set({ customerId: null, note: null }).where(eq(t.creditMovements.customerId, id));
  await tx.delete(t.loginCodes).where(inArray(t.loginCodes.phone, phones));
  await tx.delete(t.whatsappContacts).where(inArray(t.whatsappContacts.address, phones));
  await tx.delete(t.customers).where(mine);
  return { ok: true };
}
