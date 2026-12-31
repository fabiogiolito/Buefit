/* npm run db:exemplo
   Cria clientes, pedidos e itens de compras fictícios à volta do dia de hoje, só numa base de dados local e depois de db:setup.
   Todos os pedidos caem em dias com entrega. Repetir apaga e recria apenas os que usam o prefixo de telemóvel
   reservado (+351 900 000 0xx) e os itens de compras com os textos daqui. */
import { randomBytes, randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, like, or } from "drizzle-orm";
import { saveAddress } from "../src/db/addresses.ts";
import { readPlan } from "../src/db/agenda.ts";
import { readCatalog, readSettings } from "../src/db/catalog.ts";
import { customerCodeHash, randomCustomerCode, randomOrderToken, randomReference } from "../src/db/codes.ts";
import { addMovement, setUseCredits, type NewMovement } from "../src/db/credits.ts";
import { db } from "../src/db/index.ts";
import { isLocalDatabase } from "../src/db/local.ts";
import { amountColumns, insertLine } from "../src/db/orders.ts";
import * as t from "../src/db/schema.ts";
import { addDays, isoWeek, lisbonNow } from "../src/lib/dates.ts";
import { deliveryDates } from "../src/lib/delivery.ts";
import { resolveItem, shopData, type CartRef } from "../src/lib/cart.ts";
import { customerDiscount } from "../src/lib/pricing.ts";
import { mergeLines, orderAmounts, type OrderLine, type OrderStatus, type PaymentStatus } from "../src/lib/orders.ts";

if (process.env.NODE_ENV === "production" || !isLocalDatabase()) {
  console.error("Os dados de exemplo só se criam numa base de dados local.");
  process.exit(1);
}

const PREFIX = "+3519000000";
const ORDERS = 150;

let seed = 2026; // sequência fixa: correr outra vez no mesmo dia dá os mesmos pedidos
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const chance = (percent: number) => random(100) < percent;
const pick = <T>(list: readonly T[]): T => list[random(list.length)];
const sample = <T>(list: readonly T[], n: number) => {
  const rest = [...list];
  return Array.from({ length: Math.min(n, rest.length) }, () => rest.splice(random(rest.length), 1)[0]);
};

const names = [
  "Ana Conceição", "Bruno Távora", "Carla Simões", "Diogo Falcão", "Eva Brandão", "Filipe Araújo", "Graça Pinhão", "Hugo Sequeira", "Inês Galvão",
  "João Patrício", "Kátia Leitão", "Luís Mourão", "Marta Assunção", "Nuno Baião", "Olívia Sá", "Pedro Quintão", "Rita Falé", "Sérgio Lança",
  "Teresa Órfão", "Vasco Romão", "Xavier Pavão", "Zélia Cotrim", "Beatriz Mourato", "Tomás Gusmão", "Leonor Vilaça",
];
const streets = ["Rua das Amoreiras", "Avenida do Exemplo", "Travessa do Forno", "Largo da Fonte", "Rua do Moinho", "Praceta das Oliveiras"];
const notes = [
  "Alergia a amendoim e frutos secos.", "Sem coentros, por favor.", "Intolerante à lactose.", "Alergia a marisco!", "Tocar à campainha do 2.º esquerdo.",
  "Entregar depois das 18h.", "Pouco sal.",
];

const catalog = await readCatalog(db);
const zones = await db.select().from(t.zones).where(eq(t.zones.active, true)).orderBy(asc(t.zones.position));
const methods = await db.select().from(t.paymentMethods).where(eq(t.paymentMethods.active, true)).orderBy(asc(t.paymentMethods.position));
const menus = await db.select().from(t.weeklyMenus).where(eq(t.weeklyMenus.status, "publicado")).orderBy(asc(t.weeklyMenus.year), asc(t.weeklyMenus.week));
const menuItems = await db.select().from(t.weeklyMenuItems).where(eq(t.weeklyMenuItems.active, true)).orderBy(asc(t.weeklyMenuItems.id));
const shop = shopData(catalog, { items: menuItems }, (await readSettings(db)).poke);
const [user] = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.active, true)).orderBy(asc(t.users.id)).limit(1);
if (!zones.length || !methods.length || !menus.length || !catalog.priceGroups.length) {
  console.error("Falta o catálogo: corre primeiro npm run db:setup.");
  process.exit(1);
}

const now = new Date();
const today = lisbonNow(now).date;

/* Os dias com entrega, contando com os dias especiais. */
const plan = await readPlan(db, addDays(today, -200));
const open = plan ? deliveryDates(addDays(today, -200), addDays(today, 60), plan) : [];
const [past, coming] = [open.filter((date) => date < today), open.filter((date) => date >= today)];
if (!past.length || !coming.length) {
  console.error("Não há dias de entrega: escolhe-os no admin, em Dias de entrega, e repete.");
  process.exit(1);
}
/* A entrega mais próxima: para a frente se for de hoje em diante, para trás se já passou. */
const nearest = (date: string) => (date >= today ? coming.find((d) => d >= date) ?? coming.at(-1)! : past.findLast((d) => d <= date) ?? past[0]);

const at = (date: string, minutes = random(12 * 60)) => new Date(Date.parse(`${date}T08:00:00Z`) + minutes * 6e4);

/* Menu da semana do pedido; antes do primeiro menu importado usa-se esse. */
function menuFor(date: string) {
  const { year, week } = isoWeek(date);
  const menu = menus.findLast((m) => m.year < year || (m.year === year && m.week <= week)) ?? menus[0];
  return menuItems.filter((i) => i.menuId === menu.id);
}

const byKind = (kind: string) => catalog.categories.filter((c) => c.kind === kind).map((c) => c.id);
const sizesOf = (kind: string) => catalog.priceGroups.filter((g) => g.kind === kind && g.sizeId).map((g) => g.sizeId!);
function randomRef(kind: CartRef["kind"], date: string): CartRef | null {
  if (kind === "semanal") {
    const dishes = menuFor(date).filter((i) => byKind("semanal").includes(i.categoryId));
    return dishes.length ? { kind, itemId: pick(dishes).id, sizeId: pick(sizesOf(kind)) } : null;
  }
  if (kind === "propria") // às vezes dupla proteína
    return { kind, sizeId: pick(sizesOf(kind)), ingredientIds: catalog.ingredientCategories.map((c, i, all) => pick((i === 1 && chance(15) ? all.at(-1)! : c).ingredients).id) };
  if (kind === "poke")
    return { kind, typeId: pick(catalog.poke.types).id, baseId: pick(catalog.poke.bases).id, ingredientIds: sample(catalog.poke.ingredients, 3 + random(5)).map((o) => o.id) };
  const category = pick(catalog.categories.filter((c) => c.kind === "simples"));
  if (!category.weekly) return category.products.length ? { kind, productId: pick(category.products).id } : null;
  const items = menuFor(date).filter((i) => i.categoryId === category.id);
  return items.length ? { kind, itemId: pick(items).id } : null;
}

function randomLines(date: string): OrderLine[] {
  const lines: OrderLine[] = [];
  while (!lines.length || chance(62)) {
    const kind = pick(["semanal", "semanal", "semanal", "propria", "propria", "poke", "simples", "simples"] as const);
    const ref = randomRef(kind, date);
    const item = ref && resolveItem(ref, shop);
    if (item) lines.push({ ...item, id: null, quantity: kind === "semanal" || kind === "propria" ? pick([1, 2, 2, 3, 5, 5, 10]) : 1 + random(3) });
  }
  return mergeLines(lines);
}

/* Os primeiros 8 clientes compram muito e os 7 últimos deixaram de comprar há mais de dois meses. */
const customers = names.map((name, i) => ({
  name, phone: `${PREFIX}${String(i + 1).padStart(2, "0")}`, zone: zones[i % zones.length], address: `${pick(streets)} ${1 + random(120)}`,
  weight: i < 8 ? 5 : 1, until: i >= names.length - 7 ? -65 : 14,
  discountPercent: 0, companyName: null as string | null,
}));
/* Com desconto: um cliente com link de entrada, e uma empresa que paga por mês em créditos. */
const [, , discounted, company] = customers;
discounted.discountPercent = 10;
Object.assign(company, { discountPercent: 15, companyName: "Oficina do Exemplo, Lda." });
/* Só fichas, sem pedidos: uma repetida, para juntar à do cliente com desconto, e outra só com telemóvel. */
const extras = [
  { phone: `${PREFIX}${names.length + 1}`, name: "Carla Simoes" },
  { phone: `${PREFIX}${names.length + 2}` },
];

const flow: OrderStatus[] = ["criado", "confirmado", "em_preparacao", "entregue"];

/* Casos que têm de existir sempre; o resto sorteia-se. `day` é a distância a hoje. */
const special: { day: number; status: OrderStatus; note?: string; discount?: number; unverified?: typeof discounted }[] = [
  { day: 2, status: "criado" }, { day: 5, status: "criado" }, { day: -9, status: "criado" },
  { day: -3, status: "confirmado" }, { day: -6, status: "em_preparacao" },
  { day: 0, status: "em_preparacao", note: notes[0] }, { day: 1, status: "confirmado", note: notes[3], discount: 500 }, { day: 1, status: "confirmado" },
  { day: -20, status: "entregue", discount: 250 }, { day: 3, status: "cancelado" },
  { day: 4, status: "criado", unverified: discounted }, // feito sem entrar, por isso sem o desconto
];

const plans = Array.from({ length: ORDERS }, (_, i) => {
  const forced = special[i];
  // Mais pedidos perto de hoje do que há seis meses, como numa loja a crescer.
  const offset = forced?.day ?? (chance(25) ? random(15) : -Math.min(random(181), chance(50) ? random(181) : 180));
  const date = nearest(addDays(today, offset));
  const created = at(addDays(date, -1 - random(6)));
  const buyers = customers.filter((c) => date <= addDays(today, c.until));
  const pool = (buyers.length ? buyers : customers).flatMap((c) => Array<typeof c>(c.weight).fill(c));
  const status = forced?.status
    ?? (chance(6) ? "cancelado" : date < today ? "entregue" : date === today ? pick(["confirmado", "em_preparacao", "entregue"] as const) : pick(["criado", "criado", "confirmado", "confirmado", "confirmado"] as const));
  return {
    forced, date, status, customer: forced?.unverified ?? pick(pool),
    created: created < now ? created : new Date(now.getTime() - (1 + random(60 * 40)) * 6e4),
  };
}).sort((a, b) => a.created.getTime() - b.created.getTime());

/* `delivery`: a posição na lista das próximas entregas; null = 'Sem dia'. */
const shopping: { text: string; delivery: number | null; done?: true }[] = [
  { text: "Peito de frango 5 kg", delivery: 0 }, { text: "Arroz 4 kg", delivery: 0 }, { text: "Brócolos 3 kg", delivery: 0, done: true },
  { text: "Salmão 2 kg", delivery: 1 }, { text: "Batata-doce 6 kg", delivery: 1 },
  { text: "Caixas para marmitas, 200", delivery: null }, { text: "Detergente da loiça", delivery: null },
];

await db.transaction(async (tx) => {
  await tx.delete(t.shoppingItems).where(inArray(t.shoppingItems.text, shopping.map((s) => s.text)));
  await tx.insert(t.shoppingItems).values(shopping.map(({ text, delivery, done }) =>
    ({ text, deliveryDate: delivery === null ? null : coming[delivery] ?? null, ...(done && { doneAt: now, doneBy: user?.id ?? null }) })));

  const old = (await tx.select({ id: t.customers.id }).from(t.customers).where(like(t.customers.phone, `${PREFIX}__`))).map((c) => c.id);
  const mine = or(like(t.orders.customerPhone, `${PREFIX}__`), old.length ? inArray(t.orders.customerId, old) : undefined);
  await tx.delete(t.creditMovements).where(or(inArray(t.creditMovements.orderId, tx.select({ id: t.orders.id }).from(t.orders).where(mine)), old.length ? inArray(t.creditMovements.customerId, old) : undefined));
  await tx.delete(t.orders).where(mine);
  if (old.length) await tx.delete(t.customers).where(inArray(t.customers.id, old));

  const ids = new Map<string, number>();
  for (const c of customers) {
    const first = plans.find((p) => p.customer === c)?.created ?? now;
    const [row] = await tx.insert(t.customers).values({ phone: c.phone, name: c.name, companyName: c.companyName, discountPercent: c.discountPercent, createdAt: first, updatedAt: first }).returning();
    ids.set(c.phone, row.id);
    await saveAddress(tx, row.id, null, { address: c.address, zoneId: c.zone.id });
  }
  /* O primeiro tem duas moradas, para as escolher ao finalizar. */
  await saveAddress(tx, ids.get(customers[0].phone)!, null, { address: `${streets[0]} 200, escritório`, zoneId: zones[1 % zones.length].id });
  const [repeated] = await tx.insert(t.customers).values(extras).returning({ id: t.customers.id });
  await saveAddress(tx, repeated.id, null, { address: discounted.address, zoneId: null });

  for (const [index, { forced, date, status, customer, created }] of plans.entries()) {
    const items = randomLines(date);
    const discount = forced?.discount ?? (chance(5) ? pick([100, 200, 500]) : 0);
    /* Os passos até ao estado atual, por ordem, entre a criação e a entrega (ou agora). Os registados à mão nascem confirmados. */
    const byHand = status !== "criado" && chance(15);
    const phoneVerified = forced?.unverified ? false : byHand || date < addDays(today, -60) ? null : index % 3 > 0; // à mão ou de antes dos códigos: não se aplica
    const discountPercent = phoneVerified === false ? 0 : customer.discountPercent;
    const lines = items.map((line) => ({ ...line, customerDiscountCents: customerDiscount(line, discountPercent) }));
    const amounts = orderAmounts({ lines, groups: catalog.priceGroups, discountPercent, feeCents: customer.zone.feeCents, manualDiscountCents: discount });
    const reached = status === "cancelado" ? 1 + random(3) : flow.indexOf(status) + 1;
    const steps: OrderStatus[] = [...flow.slice(0, Math.max(reached, byHand ? 2 : 1)), ...(status === "cancelado" ? ["cancelado" as const] : [])];
    const end = Math.max(created.getTime() + 6e4, Math.min(at(date, 11 * 60).getTime(), now.getTime()));
    const when = (i: number) => new Date(byHand && i < 2 ? created : created.getTime() + ((end - created.getTime()) * i) / Math.max(1, steps.length - 1));

    const confirmed = steps.includes("confirmado");
    const paymentStatus: PaymentStatus = !confirmed ? "por_combinar" : status === "entregue" ? (chance(93) ? "pago" : "a_cobrar") : pick(["pago", "a_cobrar", "a_cobrar", "por_combinar"] as const);
    const reference = randomReference();
    const [order] = await tx.insert(t.orders).values({
      reference, token: randomOrderToken(reference), status, customerId: ids.get(customer.phone)!, customerName: customer.name, customerPhone: customer.phone,
      phoneVerified, noticesConsent: phoneVerified !== null, // feitos na loja: aceitaram os avisos
      zoneId: customer.zone.id, zoneName: customer.zone.name, address: customer.address, notes: forced?.note ?? (chance(15) ? pick(notes) : null),
      deliveryDate: date, paymentMethodId: paymentStatus === "por_combinar" ? null : pick(methods).id, paymentStatus,
      paidAt: paymentStatus === "pago" ? when(steps.indexOf("confirmado")) : null,
      ...amountColumns(amounts), receivedCents: paymentStatus === "pago" ? amounts.totalCents : 0,
      createdAt: created, updatedAt: when(steps.length - 1),
    }).returning({ id: t.orders.id });
    for (const [i, line] of lines.entries()) await insertLine(tx, order.id, line, i);
    await tx.insert(t.orderStatusHistory).values(steps.map((toStatus, i) =>
      ({ orderId: order.id, fromStatus: steps[i - 1] ?? null, toStatus, userId: toStatus === "criado" && !byHand ? null : (user?.id ?? null), createdAt: when(i) })));
  }

  /* Um cliente que já entrou na loja com código, em dois aparelhos. */
  const [{ phone: known }] = customers;
  await tx.update(t.customers).set({ lastLoginAt: now, updatedAt: now }).where(eq(t.customers.phone, known));
  await tx.insert(t.customerSessions).values([1, 2].map(() =>
    ({ tokenHash: randomBytes(32).toString("hex"), customerId: ids.get(known)!, phone: known, expiresAt: new Date(now.getTime() + 365 * 864e5) })));

  /* Dois com link de entrada, um deles com desconto. O código perde-se aqui, como no admin: para o usar, cria-se outro na ficha. */
  for (const { phone } of [customers[1], discounted])
    await tx.update(t.customers).set({ accessCodeHash: customerCodeHash(randomCustomerCode()), accessCodeAt: now, updatedAt: now }).where(eq(t.customers.phone, phone));

  /* Créditos: um pedido por confirmar que os quer usar, um coberto em parte e um por inteiro, de três clientes. */
  const userId = user?.id ?? null;
  const paid = { methodId: methods[0].id, receivedOn: today };
  for (const note of ["Primeira mensalidade", "Segunda mensalidade"])
    await addMovement(tx, { source: "pago_antes", amountCents: 20000, paid, note, customerId: ids.get(company.phone)!, kind: "atribuicao", key: randomUUID(), userId });
  const cases: { status: OrderStatus; credits: Pick<NewMovement, "source" | "amountCents" | "paid" | "note"> }[] = [
    { status: "criado", credits: { source: "troca", amountCents: 1500, paid: null, note: "Sessão de fotografia" } },
    { status: "confirmado", credits: { source: "troca", amountCents: 500, paid: null, note: null } },
    { status: "confirmado", credits: { source: "pago_antes", amountCents: 50000, paid, note: "Mensalidade" } },
  ];
  const used: number[] = [];
  for (const { status, credits } of cases) {
    const open = await tx.select().from(t.orders).where(and(eq(t.orders.status, status), eq(t.orders.paymentStatus, status === "criado" ? "por_combinar" : "a_cobrar"), gte(t.orders.deliveryDate, today), inArray(t.orders.customerId, [...ids.values()]))).orderBy(asc(t.orders.id));
    const order = open.find((o) => !used.includes(o.customerId!));
    if (!order) continue;
    used.push(order.customerId!);
    await addMovement(tx, { ...credits, customerId: order.customerId!, kind: "atribuicao", key: randomUUID(), userId });
    await setUseCredits(tx, order.id, true, userId);
  }
});

console.log(`Dados de exemplo: ${customers.length + extras.length} clientes, ${plans.length} pedidos e ${shopping.length} itens de compras.${user ? "" : " Sem utilizadores, o histórico fica sem autor: cria um com npm run user:create e repete."}`);
await db.$client.end();
