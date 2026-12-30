/* Ler, calcular e gravar pedidos no admin. Recebe sempre a ligação ou a transação, e corre também em
   scripts e testes: a sessão verifica-se em quem chama (páginas e server actions). */
import { and, asc, count, desc, eq, gte, inArray, lt, lte, ne, notInArray, sql, type SQL } from "drizzle-orm";
import { isDate, lisbonNow } from "../lib/dates.ts";
import {
  buildItem, MAX_QUANTITY, mergeLines, orderAmounts, orderStatuses, paymentStatuses,
  type ItemRef, type OrderAmounts, type OrderLine, type OrderStatus, type PaymentStatus,
} from "../lib/orders.ts";
import { parseEuro } from "../lib/format.ts";
import { normalizePhone } from "../lib/phone.ts";
import { loadCatalog, loadPokeRules } from "./catalog.ts";
import type { Db, Tx } from "./index.ts";
import * as t from "./schema.ts";

type Source = Db | Tx;
type OrderRow = typeof t.orders.$inferSelect;

/* Versão que o formulário leu, para não gravar por cima de alterações de outra pessoa. */
const versionOf = (row: { updatedAt: Date }) => row.updatedAt.toISOString();

/* ---------- Rascunho enviado pelo browser ---------- */

export type OrderDraft = {
  /* id de um item já gravado, ref ao catálogo, ou posição em legacyCode */
  items: { id: number | null; ref?: ItemRef; legacy?: number; quantity: number }[];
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
};
export type DraftField = "items" | "deliveryDate" | "name" | "phone" | "zoneId" | "fee" | "discount";
export type DraftErrors = Partial<Record<DraftField, string>>;

const MAX_LINES = 200;

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
export const toId = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value > 0 && value < 2 ** 31 ? value : null);
const toIds = (value: unknown) => {
  const ids = Array.isArray(value) && value.length <= 50 ? value.map(toId) : [];
  return ids.every((id) => id !== null) ? ids : [];
};

function parseRef(value: unknown): ItemRef | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const [menuItemId, productId, sizeId, typeId, baseId] = [v.menuItemId, v.productId, v.sizeId, v.typeId, v.baseId].map(toId);
  if (v.kind === "semanal" && menuItemId && sizeId) return { kind: "semanal", menuItemId, sizeId };
  if (v.kind === "propria" && sizeId) return { kind: "propria", sizeId, ingredientIds: toIds(v.ingredientIds) };
  if (v.kind === "poke" && typeId && baseId) return { kind: "poke", typeId, baseId, ingredientIds: toIds(v.ingredientIds) };
  if (v.kind === "simples" && menuItemId) return { kind: "simples", menuItemId };
  if (v.kind === "simples" && productId) return { kind: "simples", productId };
}

/* As server actions são endereços públicos: nada do que chega tem o tipo garantido. */
export function parseDraft(input: unknown): OrderDraft {
  const v = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  return {
    items: (Array.isArray(v.items) ? v.items.slice(0, MAX_LINES + 1) : []).map((item) => {
      const i = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
      const legacy = typeof i.legacy === "number" ? i.legacy : undefined;
      return { id: toId(i.id), ref: parseRef(i.ref), legacy, quantity: toId(i.quantity) ?? 0 };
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

type Saved = { row: OrderRow; lines: (OrderLine & { id: number })[] };

/* Transforma o rascunho no que se vai gravar, com os preços e totais do servidor.
   A mesma função serve a pré-visualização, a edição e a criação. */
export async function resolveDraft(db: Source, draft: OrderDraft, saved: Saved | null) {
  const errors: DraftErrors = {};
  const menuItemIds = draft.items.flatMap((i) => (i.id === null && i.ref && "menuItemId" in i.ref ? [i.ref.menuItemId] : []));
  const catalog = await loadCatalog(db);
  const pokeRules = await loadPokeRules(db);
  const menuItems = menuItemIds.length
    ? await db.select({ id: t.weeklyMenuItems.id, categoryId: t.weeklyMenuItems.categoryId, name: t.weeklyMenuItems.name, extraCents: t.weeklyMenuItems.extraCents })
      .from(t.weeklyMenuItems).innerJoin(t.weeklyMenus, eq(t.weeklyMenus.id, t.weeklyMenuItems.menuId))
      .where(and(inArray(t.weeklyMenuItems.id, menuItemIds), eq(t.weeklyMenuItems.active, true), eq(t.weeklyMenus.status, "publicado")))
    : [];
  const [zone] = draft.zoneId ? await db.select().from(t.zones).where(eq(t.zones.id, draft.zoneId)) : [];

  // Só se carrega quando faz falta: lê os ficheiros do site antigo.
  const legacyItems = draft.legacyCode ? (await (await import("./legacy-import.ts")).importLegacy(db, draft.legacyCode)).lines : [];

  const seen = new Set<number>();
  const lines = draft.items.flatMap(({ id, ref, legacy, quantity }): OrderLine[] => {
    if (!quantity || quantity > MAX_QUANTITY) errors.items = `As quantidades vão de 1 a ${MAX_QUANTITY}.`;
    if (id !== null) {
      const line = saved?.lines.find((l) => l.id === id);
      if (line && !seen.has(id)) {
        seen.add(id);
        return [{ ...line, quantity }];
      }
    } else {
      const item = legacy === undefined ? ref && buildItem(ref, catalog, menuItems, pokeRules) : legacyItems.find((l) => l.index === legacy)?.item;
      if (item) return [{ ...item, id: null, ref, legacy, quantity }];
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
    lines: merged, groups: catalog.priceGroups, feeCents: feeCents ?? 0, manualDiscountCents: discountCents ?? 0,
    saved: saved && { lines: saved.lines, packDiscountCents: saved.row.discountCents - saved.row.manualDiscountCents, packs: saved.row.packs },
  });
  if (feeCents === null) errors.fee = "Escreve um valor, por exemplo 4,00.";
  if (discountCents === null) errors.discount = "Escreve um valor, por exemplo 5,00.";
  else if (!errors.items && discountCents > amounts.maxManualCents) errors.discount = "O desconto não pode passar do valor dos itens.";
  // O limite do Postgres para um inteiro fica muito acima; isto só apanha enganos absurdos.
  if (amounts.subtotalCents > 1e8) errors.items ??= "O valor do pedido é demasiado alto.";

  const phone = normalizePhone(draft.phone);
  if (!phone) errors.phone = "Número inválido. Fora de Portugal, começa pelo indicativo.";
  if (!saved && !draft.name) errors.name = "Falta o nome.";
  if (!isDate(draft.deliveryDate) || !/^20/.test(draft.deliveryDate)) errors.deliveryDate = "Escolhe o dia de entrega.";
  if (!zone || !(zone.active || zone.id === saved?.row.zoneId)) errors.zoneId = "Escolhe a zona.";

  return { errors, lines: merged, amounts, phone, zone };
}

const loadSaved = async (db: Source, row: OrderRow): Promise<Saved> => ({ row, lines: (await loadLines(db, [row.id])).get(row.id) ?? [] });

export type ViewLine = Pick<OrderLine, "id" | "ref" | "legacy" | "kind" | "name" | "description" | "categoryName" | "sizeName" | "unitPriceCents" | "quantity">;
export const viewLine = ({ id, ref, legacy, kind, name, description, categoryName, sizeName, unitPriceCents, quantity }: OrderLine): ViewLine =>
  ({ id, ref, legacy, kind, name, description, categoryName, sizeName, unitPriceCents, quantity });

export type KnownCustomer = { name: string | null; zoneId: number | null; address: string | null };
export type Preview = { lines: ViewLine[]; amounts: OrderAmounts; errors: DraftErrors; customer: KnownCustomer | null; savedDate: string | null };

/* Totais e avisos ao mexer no formulário; não grava nada. */
export async function previewDraft(db: Source, orderId: number | null, draft: OrderDraft): Promise<Preview> {
  const [row] = orderId ? await db.select().from(t.orders).where(eq(t.orders.id, orderId)) : [];
  const { errors, lines, amounts, phone } = await resolveDraft(db, draft, row ? await loadSaved(db, row) : null);
  // Só interessa quando o número é outro: a ficha a que o pedido vai ficar ligado.
  const [customer] = phone && phone !== row?.customerPhone
    ? await db.select({ name: t.customers.name, zoneId: t.customers.lastZoneId, address: t.customers.lastAddress }).from(t.customers).where(eq(t.customers.phone, phone))
    : [];
  return { errors, lines: lines.map(viewLine), amounts, customer: customer ?? null, savedDate: row && row.status !== "arquivado" ? row.deliveryDate : null };
}

/* ---------- Gravar ---------- */

const amountColumns = (a: OrderAmounts) => ({
  subtotalCents: a.subtotalCents,
  discountCents: a.packDiscountCents + a.manualDiscountCents,
  manualDiscountCents: a.manualDiscountCents,
  deliveryFeeCents: a.feeCents,
  totalCents: a.totalCents,
  packs: a.packs,
});

/* Cliente com este telemóvel, criado se não existir. Uma ficha que já existe não muda. */
async function customerFor(tx: Tx, phone: string, details: { name: string | null; zoneId: number; address: string }) {
  const [created] = await tx.insert(t.customers)
    .values({ phone, name: details.name, lastZoneId: details.zoneId, lastAddress: details.address || null })
    .onConflictDoNothing().returning();
  return created ?? (await tx.select().from(t.customers).where(eq(t.customers.phone, phone)))[0];
}

export async function insertLine(tx: Tx, orderId: number, line: OrderLine, position: number) {
  const { components, categoryId, categoryName, kind, sizeId, sizeName, menuItemId, productId, name, description, unitPriceCents, extraCents, quantity } = line;
  const [item] = await tx.insert(t.orderItems).values({
    orderId, position, categoryId, categoryName, kind, sizeId, sizeName, menuItemId, productId, name, description, unitPriceCents, extraCents, quantity,
  }).returning({ id: t.orderItems.id });
  if (components.length) {
    await tx.insert(t.orderItemComponents).values(components.map(({ ingredientId, pokeOptionId, role, name, extraCents }, i) =>
      ({ orderItemId: item.id, position: i, ingredientId, pokeOptionId, role, name, extraCents })));
  }
}

/* `token` nasce na página do formulário e é único: um toque duplo devolve o pedido já criado. */
export async function createOrder(tx: Tx, draft: OrderDraft, token: string, userId: number): Promise<{ id: number } | { errors: DraftErrors }> {
  const { errors, lines, amounts, phone, zone } = await resolveDraft(tx, draft, null);
  if (Object.keys(errors).length || !phone || !zone) return { errors };
  const customer = await customerFor(tx, phone, { name: draft.name, zoneId: zone.id, address: draft.address });
  const [order] = await tx.insert(t.orders).values({
    token, status: "recebido", customerId: customer.id, customerName: draft.name, customerPhone: phone,
    zoneId: zone.id, zoneName: zone.name, address: draft.address, notes: draft.notes || null, internalNotes: draft.internalNotes || null,
    deliveryDate: draft.deliveryDate, ...amountColumns(amounts),
  }).onConflictDoNothing({ target: t.orders.token }).returning({ id: t.orders.id });
  if (!order) return (await tx.select({ id: t.orders.id }).from(t.orders).where(eq(t.orders.token, token)))[0];

  await tx.update(t.customers)
    .set({ name: customer.name ?? draft.name, lastZoneId: zone.id, lastAddress: draft.address || customer.lastAddress })
    .where(eq(t.customers.id, customer.id));
  await tx.insert(t.orderStatusHistory).values({ orderId: order.id, toStatus: "recebido", userId });
  for (const [i, line] of lines.entries()) await insertLine(tx, order.id, line, i);
  return order;
}

export type UpdateResult = { ok: true } | { ok: false; reason: "missing" | "conflict" } | { ok: false; reason: "invalid"; errors: DraftErrors };

export async function updateOrder(tx: Tx, id: number, version: string, draft: OrderDraft): Promise<UpdateResult> {
  const [row] = await tx.select().from(t.orders).where(eq(t.orders.id, id)).for("update");
  if (!row) return { ok: false, reason: "missing" };
  if (versionOf(row) !== version) return { ok: false, reason: "conflict" };
  const saved = await loadSaved(tx, row);
  const { errors, lines, amounts, phone, zone } = await resolveDraft(tx, draft, saved);
  if (Object.keys(errors).length || !phone || !zone) return { ok: false, reason: "invalid", errors };

  const name = draft.name || null;
  const customerId = phone === row.customerPhone ? row.customerId : (await customerFor(tx, phone, { name, zoneId: zone.id, address: draft.address })).id;
  await tx.update(t.orders).set({
    customerId, customerName: name, customerPhone: phone,
    zoneId: zone.id, zoneName: zone.id === row.zoneId ? row.zoneName : zone.name,
    address: draft.address, notes: draft.notes || null, internalNotes: draft.internalNotes || null,
    deliveryDate: draft.deliveryDate,
    routePosition: draft.deliveryDate === row.deliveryDate ? row.routePosition : null, // a ordem na rota é de cada dia
    ...amountColumns(amounts),
  }).where(eq(t.orders.id, id));

  const kept = lines.flatMap((l) => (l.id === null ? [] : [l.id]));
  await tx.delete(t.orderItems).where(and(eq(t.orderItems.orderId, id), kept.length ? notInArray(t.orderItems.id, kept) : undefined));
  for (const [position, line] of lines.entries()) {
    if (line.id === null) await insertLine(tx, id, line, position);
    else await tx.update(t.orderItems).set({ position, quantity: line.quantity }).where(eq(t.orderItems.id, line.id));
  }
  return { ok: true };
}

/* `previousVersion` deixa o formulário aberto acompanhar a mudança sem dar por conflito,
   mas só se tinha exatamente essa versão. */
export type StatusResult =
  | { ok: true; from: OrderStatus; to: OrderStatus; paymentStatus: PaymentStatus; previousVersion: string; version: string }
  | { ok: false; current: OrderStatus | null };

/* Muda o estado só se ainda for `from`. Anular é a mesma função ao contrário. */
export async function changeStatus(db: Source, id: number, from: OrderStatus, to: OrderStatus, userId: number | null): Promise<StatusResult> {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(t.orders).where(eq(t.orders.id, id)).for("update");
    if (!before || before.status !== from || from === to) return { ok: false, current: before?.status ?? null };
    const [after] = await tx.update(t.orders).set({ status: to }).where(and(eq(t.orders.id, id), eq(t.orders.status, from))).returning();
    await tx.insert(t.orderStatusHistory).values({ orderId: id, fromStatus: from, toStatus: to, userId });
    return { ok: true, from, to, paymentStatus: after.paymentStatus, previousVersion: versionOf(before), version: versionOf(after) };
  });
}

/* Devolve um pedido arquivado ao estado que tinha antes, lido do histórico. */
export async function restoreOrder(db: Source, id: number, userId: number): Promise<StatusResult> {
  const [last] = await db.select({ from: t.orderStatusHistory.fromStatus }).from(t.orderStatusHistory)
    .where(and(eq(t.orderStatusHistory.orderId, id), eq(t.orderStatusHistory.toStatus, "arquivado")))
    .orderBy(desc(t.orderStatusHistory.id)).limit(1);
  return changeStatus(db, id, "arquivado", last?.from ?? "recebido", userId);
}

export type PaymentPatch = { methodId?: number | null; status?: PaymentStatus; paidOn?: string };

/* Só o campo que mudou, para duas pessoas não desfazerem o que a outra escolheu. */
export async function savePayment(db: Source, id: number, patch: PaymentPatch): Promise<{ previousVersion: string; version: string } | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(t.orders).where(eq(t.orders.id, id)).for("update");
    if (!row) return null;
    const status = patch.status ?? row.paymentStatus;
    const day = patch.paidOn ?? lisbonNow().date;
    // Só interessa o dia: ao meio-dia UTC é o mesmo em Lisboa todo o ano.
    const paidAt = status !== "pago" ? null : row.paidAt && !patch.paidOn ? row.paidAt : new Date(`${day}T12:00:00Z`);
    const [after] = await tx.update(t.orders)
      .set({ paymentStatus: status, paidAt, paymentMethodId: patch.methodId === undefined ? row.paymentMethodId : patch.methodId })
      .where(eq(t.orders.id, id)).returning();
    return { previousVersion: versionOf(row), version: versionOf(after) };
  });
}

/* ---------- Ler ---------- */

export async function getOrder(db: Source, id: number) {
  const [found] = await db.select({ order: t.orders, customerName: t.customers.name }).from(t.orders)
    .innerJoin(t.customers, eq(t.customers.id, t.orders.customerId)).where(eq(t.orders.id, id));
  if (!found) return null;
  const { order: row, customerName } = found;
  const { lines } = await loadSaved(db, row);
  const history = await db.select({ id: t.orderStatusHistory.id, from: t.orderStatusHistory.fromStatus, to: t.orderStatusHistory.toStatus, at: t.orderStatusHistory.createdAt, by: t.users.name })
    .from(t.orderStatusHistory).leftJoin(t.users, eq(t.users.id, t.orderStatusHistory.userId))
    .where(eq(t.orderStatusHistory.orderId, id)).orderBy(desc(t.orderStatusHistory.id));
  return {
    id: row.id, token: row.token, version: versionOf(row), status: row.status, createdAt: row.createdAt,
    paymentStatus: row.paymentStatus, paymentMethodId: row.paymentMethodId, paidOn: row.paidAt && lisbonNow(row.paidAt).date,
    name: row.customerName ?? "", customerName, phone: row.customerPhone,
    zoneId: row.zoneId, zoneName: row.zoneName, address: row.address, notes: row.notes ?? "", internalNotes: row.internalNotes ?? "",
    deliveryDate: row.deliveryDate, lines: lines.map(viewLine),
    amounts: {
      subtotalCents: row.subtotalCents, packDiscountCents: row.discountCents - row.manualDiscountCents, manualDiscountCents: row.manualDiscountCents,
      feeCents: row.deliveryFeeCents, totalCents: row.totalCents, packs: row.packs,
    } satisfies OrderAmounts,
    history,
  };
}
export type OrderView = NonNullable<Awaited<ReturnType<typeof getOrder>>>;

export const PAGE_SIZE = 50;
export type OrderFilters = {
  view: "proximos" | "anteriores" | "arquivados";
  search: string;
  status: OrderStatus | null;
  payment: PaymentStatus | null;
  zoneId: number | null;
  from: string | null;
  to: string | null;
  alert: "nunca-recebidos" | "por-fechar" | null;
  page: number;
};

/* Lê os filtros do URL; o que não se percebe é como se não estivesse lá. */
export function parseFilters(params: Record<string, string | string[] | undefined>): OrderFilters {
  const get = (key: string) => [params[key]].flat()[0]?.trim().slice(0, 100) ?? "";
  const one = <T extends string>(key: string, options: readonly T[]) => options.find((o) => o === get(key)) ?? null;
  const day = (key: string) => (isDate(get(key)) && /^20/.test(get(key)) ? get(key) : null);
  return {
    view: one("vista", ["proximos", "anteriores", "arquivados"]) ?? "proximos",
    search: get("q"),
    status: one("estado", orderStatuses.filter((s) => s !== "arquivado")),
    payment: one("pagamento", paymentStatuses),
    zoneId: toId(Number(get("zona"))),
    from: day("de"), to: day("ate"),
    alert: one("aviso", ["nunca-recebidos", "por-fechar"]),
    page: Math.min(toId(Number(get("pagina"))) ?? 1, 1e6),
  };
}

const { orders, customers } = t;
/* Minúsculas e sem acentos: separa as letras dos acentos e deita estes fora. */
const plainSql = (value: SQL) => sql`lower(regexp_replace(normalize(${value}, NFD), '[\\u0300-\\u036f]', '', 'g'))`;
const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/* '#0042' é só o número do pedido; '42' também procura no telemóvel a partir de 3 algarismos; o resto é nome. */
function searchCondition(search: string): SQL {
  const digits = search.replace(/\D/g, "").replace(/^00/, "");
  const number = Number(digits);
  const byId = digits && digits.length <= 9 ? sql`${orders.id} = ${number}` : sql`false`;
  if (/^#\s*\d+$/.test(search)) return byId;
  if (/^[+\d\s().-]+$/.test(search) && digits) return digits.length >= 3 ? sql`(${byId} or strpos(${orders.customerPhone}, ${digits}) > 0)` : byId;
  const name = plainSql(sql`coalesce(${orders.customerName}, '') || ' ' || coalesce(${customers.name}, '')`);
  return sql`(${sql.join(plain(search).split(/\s+/).map((word) => sql`strpos(${name}, ${word}) > 0`), sql` and `)})`;
}

const neverReceived = eq(orders.status, "criado");
const leftOpen = (today: string) => and(lt(orders.deliveryDate, today), notInArray(orders.status, ["entregue", "arquivado"]));

export async function listOrders(db: Source, filters: OrderFilters, today: string) {
  const { search, alert, from, to, view } = filters;
  const where: (SQL | undefined)[] = [
    filters.payment ? eq(orders.paymentStatus, filters.payment) : undefined,
    filters.zoneId ? eq(orders.zoneId, filters.zoneId) : undefined,
    from ? gte(orders.deliveryDate, from) : undefined,
    to ? lte(orders.deliveryDate, to) : undefined,
  ];
  let newestFirst = false;
  if (search) {
    where.push(searchCondition(search)); // em todos os pedidos, arquivados incluídos
    newestFirst = true;
  } else if (alert) {
    where.push(alert === "por-fechar" ? leftOpen(today) : neverReceived);
  } else if (view === "arquivados") {
    where.push(eq(orders.status, "arquivado"));
    newestFirst = true;
  } else {
    where.push(ne(orders.status, "arquivado"));
    if (!from && !to) where.push(view === "anteriores" ? lt(orders.deliveryDate, today) : gte(orders.deliveryDate, today));
    newestFirst = view === "anteriores" && !from && !to;
  }
  if (filters.status && (search || view !== "arquivados")) where.push(eq(orders.status, filters.status));

  const rows = await db.select({
    id: orders.id, status: orders.status, paymentStatus: orders.paymentStatus, createdAt: orders.createdAt, deliveryDate: orders.deliveryDate,
    name: sql<string | null>`coalesce(${orders.customerName}, ${customers.name})`, phone: orders.customerPhone,
    zoneName: orders.zoneName, address: orders.address, totalCents: orders.totalCents,
    dayCount: sql<number>`(count(*) over (partition by ${orders.deliveryDate}))::int`, // do dia inteiro, não só desta página
    total: sql<number>`(count(*) over ())::int`,
  }).from(orders).innerJoin(customers, eq(customers.id, orders.customerId)).where(and(...where))
    .orderBy(newestFirst ? desc(orders.deliveryDate) : asc(orders.deliveryDate), asc(orders.id))
    .limit(PAGE_SIZE).offset((filters.page - 1) * PAGE_SIZE);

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
    neverReceived: sql<number>`(count(*) filter (where ${neverReceived}))::int`,
    leftOpen: sql<number>`(count(*) filter (where ${leftOpen(today)}))::int`,
  }).from(orders);
  return row;
}

/* Tudo o que há para produzir num dia. `part` diz se um componente de poke é o tipo, a base ou um ingrediente. */
export async function kitchenOrders(db: Source, date: string) {
  const rows = await db.select({ id: orders.id, status: orders.status, notes: orders.notes, internalNotes: orders.internalNotes }).from(orders)
    .where(and(eq(orders.deliveryDate, date), ne(orders.status, "arquivado"))).orderBy(asc(orders.id));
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

/* Próximo dia com pedidos, a contar de hoje; hoje se não houver nenhum. */
export async function nextKitchenDay(db: Source, today: string) {
  const [row] = await db.select({ date: orders.deliveryDate, orders: count() }).from(orders)
    .where(and(gte(orders.deliveryDate, today), ne(orders.status, "arquivado"))).groupBy(orders.deliveryDate).orderBy(asc(orders.deliveryDate)).limit(1);
  return row?.date ?? today;
}
