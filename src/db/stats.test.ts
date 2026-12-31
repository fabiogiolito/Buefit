/* Contra a base de dados local, com valores calculados à mão. Cada teste corre numa transação que se desfaz no fim. */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after } from "node:test";
import { eq, sql } from "drizzle-orm";
import type { OrderStatus, PaymentStatus } from "../lib/orders.ts";
import type { Tx } from "./index.ts";
import { isLocalDatabase } from "./local.ts";
import { listAddresses } from "./addresses.ts";
import * as t from "./schema.ts";

const options = { skip: !isLocalDatabase() && "sem base de dados local" };
const { db } = options.skip ? { db: null! } : await import("./index.ts");
const { eraseCustomer, findOrCreateCustomer, getCustomer, listCustomers, mergeCustomers, updateCustomer } = await import("./customers.ts");
const { exportKinds } = await import("./export.ts");
const { getOrder, listOrders, parseDraft, parseFilters, updateOrder } = await import("./orders.ts");
const stats = await import("./stats.ts");
after(() => db?.$client.end());

class Rollback extends Error {}
const inTransaction = (run: (tx: Tx) => Promise<void>) => async () => {
  await db.transaction(async (tx) => {
    await run(tx);
    throw new Rollback();
  }).catch((error) => {
    if (!(error instanceof Rollback)) throw error;
  });
};

const october = { from: "2026-10-01", to: "2026-10-31" };
const september = { from: "2026-09-01", to: "2026-09-30" };
const today = "2026-10-20";

type Item = { kind: "semanal" | "propria" | "poke" | "simples"; name: string; size?: string; quantity: number; unit: number; parts?: { ingredient?: number; poke?: number; role: string; name: string }[] };

async function fixture(tx: Tx) {
  await tx.delete(t.creditMovements);
  await tx.delete(t.orders);
  await tx.delete(t.customers);
  const categories = await tx.select().from(t.categories);
  const zones = await tx.select().from(t.zones);
  const sizes = await tx.select().from(t.mealSizes);
  const [mbway, onDelivery, transfer] = await tx.insert(t.paymentMethods).values(["Teste MB Way", "Teste na entrega", "Teste transferência"].map((name) => ({ name }))).returning();
  const ingredients = await tx.select().from(t.ingredients);
  const [b1, p5] = ["B1", "P5"].map((code) => ingredients.find((i) => i.legacyCode === code)!);
  const [salmon] = await tx.select().from(t.pokeOptions).where(eq(t.pokeOptions.legacyCode, "K1"));
  const [ana, bruno] = await tx.insert(t.customers).values([
    { phone: "+351900000901", name: "Ana Sigilosa", notes: "Nota interna da Ana" }, { phone: "+351900000902", name: "Bruno Ávila" },
  ]).returning();
  await tx.insert(t.customerAddresses).values({ customerId: ana.id, address: "Rua Reservada 1", isDefault: true });

  const add = async (customer: typeof ana, deliveryDate: string, zone: string, status: OrderStatus, paymentStatus: PaymentStatus, paymentMethodId: number | null, items: Item[], fee: number, discount = 0) => {
    const { id: zoneId, name: zoneName } = zones.find((z) => z.name === zone)!;
    const subtotalCents = items.reduce((sum, i) => sum + i.unit * i.quantity, 0);
    const [order] = await tx.insert(t.orders).values({
      token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(), status, customerId: customer.id, customerName: customer.name, customerPhone: customer.phone, zoneId, zoneName, address: "Rua Reservada 1", notes: "Nota da cliente", internalNotes: "Nota da equipa",
      deliveryDate, paymentMethodId, paymentStatus, paidAt: paymentStatus === "pago" ? new Date() : null, subtotalCents, discountCents: discount, deliveryFeeCents: fee, totalCents: subtotalCents - discount + fee, receivedCents: paymentStatus === "pago" ? subtotalCents - discount + fee : 0,
    }).returning();
    for (const { kind, name, size, quantity, unit, parts } of items) {
      const category = categories.find((c) => c.kind === kind && (kind !== "simples" || c.name === "Sopas"))!;
      const [item] = await tx.insert(t.orderItems).values({ orderId: order.id, kind, categoryId: category.id, categoryName: category.name, sizeId: sizes.find((s) => s.code === size)?.id, sizeName: size, name, unitPriceCents: unit, quantity }).returning();
      if (parts) await tx.insert(t.orderItemComponents).values(parts.map((c, position) => ({ orderItemId: item.id, position, ingredientId: c.ingredient, pokeOptionId: c.poke, role: c.role, name: c.name })));
    }
    return order.id;
  };
  const meal = (quantity: number): Item => ({ kind: "semanal", name: "Prato do teste", size: "M", quantity, unit: 760 });
  const own = [{ ingredient: b1.id, role: "Base", name: b1.name }, { ingredient: b1.id, role: "Acompanhamento", name: b1.name }, { ingredient: p5.id, role: "Proteína", name: p5.name }];
  const orders = {
    a: await add(ana, "2026-10-02", "Lisboa", "entregue", "pago", mbway.id, [meal(10)], 400, 200),
    b: await add(ana, "2026-10-16", "Lisboa", "confirmado", "a_cobrar", onDelivery.id, [
      { kind: "propria", name: "Marmita personalizada", size: "L", quantity: 2, unit: 1000, parts: own }, { kind: "simples", name: "Sopa do teste", quantity: 1, unit: 280 },
    ], 400),
    c: await add(bruno, "2026-10-16", "Sintra", "confirmado", "por_combinar", null, [{ kind: "poke", name: "Poke de Salmão", quantity: 1, unit: 1400, parts: [{ poke: salmon.id, role: "Tipo", name: "Salmão" }] }], 550),
    d: await add(bruno, "2026-10-20", "Lisboa", "criado", "por_combinar", null, [meal(1)], 400),
    e: await add(ana, "2026-10-21", "Lisboa", "cancelado", "pago", mbway.id, [{ ...meal(1), unit: 10000 }], 0),
    f: await add(bruno, "2026-09-30", "Sintra", "entregue", "pago", transfer.id, [meal(1)], 550),
  };
  return { ana, bruno, orders, mbway, onDelivery, b1, p5, salmon, add, meal };
}

const list = (tx: Tx, patch: Partial<Parameters<typeof listCustomers>[1]> = {}, day = today, inactiveDays = 45) =>
  listCustomers(tx, { search: "", sort: "ultima", ascending: false, only: null, credits: false, discount: false, zoneId: null, page: 1, ...patch }, day, inactiveDays);

test("totais, período anterior e por confirmar", options, inTransaction(async (tx) => {
  await fixture(tx);
  const total = await stats.periodTotals(tx, october);
  assert.deepEqual([total.totalCents, total.paidCents, total.dueCents, total.orders, total.meals, Math.round(total.totalCents / total.orders)], [12430, 7800, 4630, 3, 12, 4143]);
  assert.deepEqual([total.subtotalCents, total.discountCents, total.feeCents], [11280, 200, 1350]);
  const waiting = await stats.unconfirmedTotals(tx, october);
  assert.deepEqual([waiting.orders, waiting.totalCents, waiting.paid], [1, 1160, 0]);
  const before = await stats.periodTotals(tx, september);
  assert.deepEqual([before.totalCents, before.orders, before.meals], [1310, 1, 1]);
}));

test("dias, semanas, métodos e zonas", options, inTransaction(async (tx) => {
  const { mbway, onDelivery } = await fixture(tx);
  const days = await stats.totalsByTime(tx, october, "dia");
  assert.equal(days.length, 31); // com os dias vazios e a mudança da hora a 25/10
  assert.deepEqual(new Set(days.map((d) => d.start)).size, 31);
  const day = days.find((d) => d.start === "2026-10-16")!;
  assert.deepEqual([day.orders, day.meals, day.totalCents], [2, 2, 4630]);
  assert.deepEqual(days[0], { start: "2026-10-01", orders: 0, meals: 0, subtotalCents: 0, discountCents: 0, customerDiscountCents: 0, feeCents: 0, paidCents: 0, prepaidCents: 0, dueCents: 0, tradeCents: 0, totalCents: 0 });

  const weeks = await stats.totalsByTime(tx, october, "semana");
  assert.deepEqual(weeks.map((w) => [w.start, w.totalCents]), [["2026-09-28", 7800], ["2026-10-05", 0], ["2026-10-12", 4630], ["2026-10-19", 0], ["2026-10-26", 0]]);
  assert.deepEqual((await stats.totalsByTime(tx, { from: "2026-09-01", to: "2026-10-31" }, "mes")).map((m) => [m.start, m.totalCents]), [["2026-09-01", 1310], ["2026-10-01", 12430]]);

  const methods = await stats.totalsByMethod(tx, october);
  assert.deepEqual(methods.map((m) => [m.name, m.paidCents, m.dueCents, m.totalCents]), [["Teste MB Way", 7800, 0, 7800], ["Teste na entrega", 0, 2680, 2680], ["Por combinar", 0, 1950, 1950]]);
  const split = await stats.methodsByTime(tx, october, "mes", [mbway.id, 0]);
  assert.deepEqual(new Map(split.map((r) => [r.methodId, r.totalCents])), new Map([[mbway.id, 7800], [0, 1950], [null, 2680]]));
  assert.ok(onDelivery.id);

  const zones = await stats.totalsByZone(tx, october, september);
  assert.deepEqual(zones.map((z) => [z.name, z.orders, z.totalCents, z.feeCents, z.previousCents]), [["Lisboa", 2, 10480, 800, 0], ["Sintra", 1, 1950, 550, 1310]]);
}));

test("rankings por quantidade, com o que ninguém pediu a zero", options, inTransaction(async (tx) => {
  const { b1, p5, orders, add, bruno, meal } = await fixture(tx);
  const meals = await stats.mealRanking(tx, october, september);
  assert.deepEqual(meals, [
    { name: "Prato do teste", group: null, quantity: 10, previous: 1, sizes: { M: 10 } }, { name: "Marmitas personalizadas", group: null, quantity: 2, previous: 0, sizes: { L: 2 } },
  ]);
  const ingredients = await stats.ingredientRanking(tx, october, september);
  assert.deepEqual(ingredients.slice(0, 2).map((i) => [i.name, i.quantity]), [[b1.name, 4], [p5.name, 2]]);
  assert.equal(ingredients.length, await tx.$count(t.ingredients, eq(t.ingredients.active, true)));
  assert.ok(ingredients.slice(2).every((i) => i.quantity === 0));
  const types = await stats.pokeRanking(tx, october, september, "tipo");
  assert.deepEqual([types[0].name, types[0].quantity], ["Salmão", 1]);
  const extras = await stats.extraRanking(tx, october, september);
  assert.deepEqual([extras[0].name, extras[0].group, extras[0].quantity], ["Sopa do teste", "Sopas", 1]);
  assert.ok(extras.length > 1);

  // Mudou de nome: continua a ser o mesmo ingrediente, com o nome mais recente. O mesmo prato noutra escrita também.
  const [item] = await tx.select().from(t.orderItems).where(eq(t.orderItems.orderId, orders.b));
  await tx.update(t.orderItemComponents).set({ name: "Nome novo" }).where(sql`${t.orderItemComponents.orderItemId} = ${item.id} and ${t.orderItemComponents.position} = 1`);
  await add(bruno, "2026-10-30", "Lisboa", "confirmado", "por_combinar", null, [{ ...meal(3), name: "prato do teste ", size: "L" }], 0);
  assert.equal((await stats.ingredientRanking(tx, october, september))[0].quantity, 4);
  assert.deepEqual((await stats.mealRanking(tx, october, september))[0].sizes, { M: 10, L: 3 });
}));

test("exportações: a coluna total soma a receita do ecrã", options, inTransaction(async (tx) => {
  await fixture(tx);
  const cents = (value: string) => Number(value.replace(",", ""));
  const table = async (kind: keyof typeof exportKinds) => (await exportKinds[kind](tx, october)).slice(1).trimEnd().split("\r\n").map((line) => line.split(";"));
  const [head, ...orders] = await table("pedidos");
  const column = (name: string) => orders.reduce((sum, row) => sum + cents(row[head.indexOf(`"${name}"`)]), 0);
  assert.equal(orders.length, 3);
  assert.equal(column("Total"), (await stats.periodTotals(tx, october)).totalCents);
  assert.equal(column("Subtotal") + column("Descontos") + column("Taxa de entrega"), 12430);
  assert.match(orders[0].join(";"), /^"#[A-Z2-9]{6}";02\/10\/2026;\d\d\/\d\d\/\d{4};"Entregue";"Ana Sigilosa";"\(\+351\) 900 000 901"/);

  const items = (await table("itens")).slice(1);
  assert.equal(items.reduce((sum, row) => sum + cents(row[8]), 0), 11280);
  const totals = await table("totais");
  const view = (name: string) => totals.filter((row) => row[0] === `"${name}"`);
  for (const name of ["Período", "Dia", "Mês", "Método", "Zona"]) assert.equal(view(name).reduce((sum, row) => sum + cents(row[9]), 0), 12430, name);
  assert.deepEqual(view("Por confirmar")[0].slice(2), ["1", "1", "7,60", "0,00", "4,00", "", "", "", "", "", "0,00"]);
  for (const kind of ["pedidos", "itens", "totais", "creditos"] as const) assert.doesNotMatch(await exportKinds[kind](tx, october), /Nota da equipa|Nota interna/);
}));

test("desconto do cliente: à parte nas estatísticas e no fim dos três CSV, já incluído nos descontos", options, inTransaction(async (tx) => {
  const { orders } = await fixture(tx);
  await tx.update(t.orderItems).set({ customerDiscountCents: 76 }).where(eq(t.orderItems.orderId, orders.a));
  await tx.update(t.orders).set({ customerDiscountPercent: 10, customerDiscountCents: 760, discountCents: 960, totalCents: 7040, receivedCents: 7040 }).where(eq(t.orders.id, orders.a));
  const total = await stats.periodTotals(tx, october);
  assert.deepEqual([total.discountCents, total.customerDiscountCents, total.totalCents], [960, 760, 12430 - 760]);
  for (const list of [await stats.totalsByTime(tx, october, "dia"), await stats.totalsByMethod(tx, october), await stats.totalsByZone(tx, october, september)])
    assert.equal(list.reduce((sum, m) => sum + m.customerDiscountCents, 0), 760);
  const table = async (kind: keyof typeof exportKinds) => (await exportKinds[kind](tx, october)).slice(1).trimEnd().split("\r\n").map((line) => line.split(";"));
  const sum = (rows: string[][]) => rows.reduce((s, row) => s + Number(row.at(-1)!.replace(",", "")), 0);
  for (const kind of ["pedidos", "itens", "totais"] as const) {
    const [head, ...rows] = await table(kind);
    assert.equal(head.at(-1), '"Desconto do cliente"');
    if (kind !== "totais") assert.equal(sum(rows), -760, kind);
    else for (const name of ["Período", "Dia", "Mês", "Método", "Zona"]) assert.equal(sum(rows.filter((row) => row[0] === `"${name}"`)), -760, name);
  }
}));

test("clientes com desconto: filtro, pesquisa pela empresa, juntar nos dois sentidos e apagar", options, inTransaction(async (tx) => {
  const { ana, bruno, orders } = await fixture(tx);
  const set = (id: number, companyName: string | null, discountPercent: number) => tx.update(t.customers).set({ companyName, discountPercent }).where(eq(t.customers.id, id));
  const ids = async (patch: object) => (await list(tx, patch, "2026-12-01")).customers.map((c) => c.id);
  await set(ana.id, "Clínica São João", 10);
  assert.deepEqual(await ids({ discount: true }), [ana.id]);
  assert.deepEqual(await ids({ discount: true, only: "inativos", search: "ana" }), [ana.id]);
  assert.deepEqual([await ids({ discount: true, credits: true }), await ids({ discount: true, search: "bruno" })], [[], []]);
  for (const search of ["clinica", "SÃO joão", "ana clínica"]) assert.deepEqual(await ids({ search }), [ana.id], search);
  const found = (await listOrders(tx, parseFilters({ q: "sao joao" }), today)).orders;
  assert.ok(found.length > 0 && found.every((o) => o.companyName === "Clínica São João"));

  // Fica o desconto de quem fica, mesmo zero; a empresa só se copia se faltar.
  const merged = async (keep: number, gone: number) => {
    let result: unknown;
    await tx.transaction(async (inner) => {
      await mergeCustomers(inner, keep, gone);
      const rows = await inner.select().from(t.customers);
      result = [keep, gone].map((id) => { const c = rows.find((r) => r.id === id)!; return [c.companyName, c.discountPercent]; });
      throw new Rollback();
    }).catch((e) => { if (!(e instanceof Rollback)) throw e; });
    return result;
  };
  assert.deepEqual(await merged(bruno.id, ana.id), [["Clínica São João", 0], [null, 0]]);
  await set(bruno.id, "Oficina", 15);
  assert.deepEqual(await merged(bruno.id, ana.id), [["Oficina", 15], [null, 0]]);
  assert.deepEqual(await merged(ana.id, bruno.id), [["Clínica São João", 10], [null, 0]]);

  await tx.update(t.orders).set({ status: "entregue" }).where(eq(t.orders.id, orders.b));
  assert.deepEqual(await eraseCustomer(tx, ana.id), { ok: true });
  for (const table of ["customers", "orders"]) assert.equal((await tx.execute(sql`select 1 from ${sql.identifier(table)} x where x::text ~ 'São João'`)).rows.length, 0);
  assert.deepEqual(await ids({ discount: true }), [bruno.id]);
}));

test("clientes: valores, ordenação, pesquisa e quem deixou de comprar", options, inTransaction(async (tx) => {
  const { ana, bruno, add, meal } = await fixture(tx);
  const [only] = await tx.insert(t.customers).values({ phone: "+351900000903", name: "Carla só criou" }).returning();
  await add(only, "2026-10-25", "Lisboa", "criado", "por_combinar", null, [meal(1)], 0);

  const { customers, counts } = await list(tx);
  const find = (id: number) => customers.find((c) => c.id === id)!;
  const pick = (c: (typeof customers)[number]) => [c.orders, c.totalCents, c.everyDays, c.lastDate, c.waiting];
  assert.deepEqual(pick(find(ana.id)), [2, 10480, 14, "2026-10-16", 0]);
  assert.deepEqual(pick(find(bruno.id)), [2, 3260, 16, "2026-10-16", 1]);
  assert.deepEqual(pick(find(only.id)), [0, 0, null, null, 1]);
  assert.deepEqual(counts, { all: 3, inactive: 0 });

  const ids = async (patch: object, day?: string) => (await list(tx, patch, day)).customers.map((c) => c.id);
  assert.deepEqual(await ids({ sort: "valor" }), [ana.id, bruno.id, only.id]);
  assert.deepEqual(await ids({ sort: "frequencia", ascending: true }), [ana.id, bruno.id, only.id]);
  assert.deepEqual(await ids({ sort: "frequencia" }), [bruno.id, ana.id, only.id]); // sem frequência fica no fim nos dois sentidos
  for (const search of ["avila BRUNO", "900 000 902", "+351 900000902", "00351900000902"]) assert.deepEqual(await ids({ search }), [bruno.id], search);
  assert.deepEqual(await ids({ search: "%" }), []);

  assert.deepEqual(await ids({ only: "inativos" }, "2026-11-30"), []); // 45 dias certos ainda não contam
  const late = await list(tx, { only: "inativos" }, "2026-12-01");
  assert.deepEqual([late.counts, late.customers[0].daysSince], [{ all: 3, inactive: 2 }, 46]);
  assert.equal((await list(tx, {}, "2026-10-01")).customers.find((c) => c.id === ana.id)!.daysSince, -15);

  const profile = await getCustomer(tx, ana.id, today, 45);
  assert.ok(profile?.mergedInto === null);
  assert.deepEqual(profile.dishes[0], { name: "Prato do teste", quantity: 10 }); // o cancelado não conta
  assert.equal(profile.ingredients[0].quantity, 4);
  assert.deepEqual(profile.history.map((o) => o.status), ["cancelado", "confirmado", "entregue"]);
}));

test("clientes: por zona e com créditos, nas contagens, na lista e nas páginas", options, inTransaction(async (tx) => {
  const { ana, bruno, mbway } = await fixture(tx);
  const zones = await tx.select().from(t.zones);
  const zone = (name: string) => zones.find((z) => z.name === name)!.id;
  await tx.update(t.customerAddresses).set({ zoneId: zone("Lisboa") }).where(eq(t.customerAddresses.customerId, ana.id));
  await tx.insert(t.customerAddresses).values({ customerId: bruno.id, address: "Rua B", zoneId: zone("Sintra"), isDefault: true });
  await tx.insert(t.creditMovements).values({ customerId: ana.id, amountCents: 500, kind: "atribuicao", source: "pago_antes", paymentMethodId: mbway.id, receivedOn: "2026-10-03", key: crypto.randomUUID() });
  const late = "2026-12-01";
  const found = async (patch: object) => { const { counts, customers } = await list(tx, patch, late); return [counts.all, counts.inactive, customers.map((c) => c.id)]; };
  assert.deepEqual(await found({ zoneId: zone("Lisboa") }), [1, 1, [ana.id]]);
  assert.deepEqual(await found({ zoneId: zone("Sintra"), only: "inativos" }), [1, 1, [bruno.id]]);
  assert.deepEqual(await found({ credits: true }), [1, 1, [ana.id]]);
  assert.deepEqual(await found({ credits: true, only: "inativos", zoneId: zone("Lisboa"), search: "ana" }), [1, 1, [ana.id]]);
  assert.deepEqual(await found({ credits: true, zoneId: zone("Sintra") }), [0, 0, []]);

  const many = await tx.insert(t.customers).values(Array.from({ length: 51 }, (_, i) => ({ phone: `+3519000010${String(i).padStart(2, "0")}` }))).returning();
  await tx.insert(t.customerAddresses).values(many.map((c) => ({ customerId: c.id, address: "Rua C", zoneId: zone("Sintra"), isDefault: true })));
  const second = await list(tx, { zoneId: zone("Sintra"), page: 2 });
  assert.deepEqual([second.counts.all, second.customers.length], [52, 2]);
}));

test("estatísticas: só começam com um pedido que conte ou um carregamento", options, inTransaction(async (tx) => {
  const { bruno, mbway, add, meal } = await fixture(tx);
  await tx.delete(t.orders);
  assert.equal(await stats.hasStarted(tx), false);
  await add(bruno, "2026-10-20", "Lisboa", "criado", "por_combinar", null, [meal(1)], 0);
  assert.equal(await stats.hasStarted(tx), false);
  await add(bruno, "2025-01-10", "Lisboa", "confirmado", "por_combinar", null, [meal(1)], 0);
  assert.equal(await stats.hasStarted(tx), true);
  await tx.delete(t.orders);
  await tx.insert(t.creditMovements).values({ customerId: bruno.id, amountCents: 500, kind: "atribuicao", source: "pago_antes", paymentMethodId: mbway.id, receivedOn: "2025-01-03", key: crypto.randomUUID() });
  assert.equal(await stats.hasStarted(tx), true);
}));

test("juntar: pedidos movidos, somas iguais e o telemóvel antigo vai para o registo certo", options, inTransaction(async (tx) => {
  const { ana, bruno, orders } = await fixture(tx);
  const before = await stats.periodTotals(tx, october);
  const [old] = await tx.insert(t.customers).values({ phone: "+351900000903", mergedIntoId: ana.id }).returning();
  assert.equal(await mergeCustomers(tx, ana.id, ana.id), null);
  assert.equal(await mergeCustomers(tx, bruno.id, old.id), null);

  assert.equal(await mergeCustomers(tx, bruno.id, ana.id), 3);
  assert.deepEqual(await stats.periodTotals(tx, october), before);
  const { customers } = await list(tx);
  assert.deepEqual(customers.map((c) => [c.id, c.orders, c.totalCents]), [[bruno.id, 4, 13740]]);
  const [kept] = await tx.select().from(t.customers).where(eq(t.customers.id, bruno.id));
  assert.deepEqual([kept.name, (await listAddresses(tx, bruno.id)).map((a) => a.address).join(), kept.notes], ["Bruno Ávila", "Rua Reservada 1", "Nota interna da Ana"]);
  assert.deepEqual(await getCustomer(tx, ana.id, today, 45), { mergedInto: bruno.id });
  assert.deepEqual((await list(tx, { search: "900000901" })).customers.map((c) => c.id), [bruno.id]);

  // Sem cadeias: o telemóvel de um registo já junto a este também segue para o final.
  for (const phone of [ana.phone, old.phone]) assert.equal((await findOrCreateCustomer(tx, phone, "Outra vez")).id, bruno.id);
  assert.equal(await tx.$count(t.customers), 3);

  // Um pedido editado para o telemóvel antigo também fica no registo final.
  const view = (await getOrder(tx, orders.f))!;
  const draft = parseDraft({ ...view, items: view.lines.map(({ id, quantity }) => ({ id, quantity })), phone: ana.phone, fee: "5,50", discount: "" });
  assert.deepEqual(await updateOrder(tx, orders.f, view.version, draft), { ok: true });
  assert.equal((await tx.select().from(t.orders).where(eq(t.orders.id, orders.f)))[0].customerId, bruno.id);
}));

test("editar: telemóvel de outro propõe juntar, o antigo do próprio troca, e há aviso de conflito", options, inTransaction(async (tx) => {
  const { ana, bruno, orders } = await fixture(tx);
  const edit = { name: "Ana Nova", phone: ana.phone, companyName: null, discountPercent: 0, address: null, zoneId: null, notes: "x" };
  const version = async () => (await tx.select().from(t.customers).where(eq(t.customers.id, ana.id)))[0].updatedAt.toISOString();
  assert.deepEqual(await updateCustomer(tx, ana.id, "outra", edit), { ok: false, reason: "conflict" });
  assert.deepEqual(await updateCustomer(tx, ana.id, await version(), { ...edit, phone: bruno.phone }), { ok: false, reason: "phone", other: { id: bruno.id, name: bruno.name } });
  assert.deepEqual(await updateCustomer(tx, ana.id, await version(), edit), { ok: true });
  assert.equal((await getOrder(tx, orders.a))!.name, "Ana Sigilosa");

  await mergeCustomers(tx, ana.id, bruno.id);
  assert.deepEqual(await updateCustomer(tx, ana.id, await version(), { ...edit, phone: bruno.phone }), { ok: true });
  assert.equal((await findOrCreateCustomer(tx, ana.phone, null)).id, ana.id);
}));

test("apagar: bloqueia com entregas por fazer, não deixa dados em nenhuma tabela e a receita não muda", options, inTransaction(async (tx) => {
  const { ana, bruno, orders } = await fixture(tx);
  assert.deepEqual(await eraseCustomer(tx, ana.id), { ok: false, reason: "undelivered", orderIds: [orders.b] });
  assert.deepEqual(await eraseCustomer(tx, bruno.id), { ok: false, reason: "undelivered", orderIds: [orders.c, orders.d] });
  await tx.update(t.orders).set({ status: "entregue" }).where(eq(t.orders.id, orders.b));
  await tx.insert(t.customers).values({ phone: "+351900000903", mergedIntoId: ana.id });

  const year = { from: "2026-01-01", to: "2026-12-31" };
  const read = async () => [await stats.periodTotals(tx, year), await stats.totalsByMethod(tx, year), await stats.totalsByZone(tx, year, year), await stats.mealRanking(tx, year, year)];
  const before = await read();
  const [{ token }] = await tx.select().from(t.orders).where(eq(t.orders.id, orders.a));
  assert.deepEqual(await eraseCustomer(tx, ana.id), { ok: true });
  assert.deepEqual(await read(), before);

  const tables = (await tx.execute<{ name: string }>(sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows;
  assert.ok(tables.length > 20);
  for (const { name } of tables) {
    const { rows } = await tx.execute(sql`select 1 from ${sql.identifier(name)} x where x::text ~ ${`900000901|900000903|Sigilosa|Nota interna da Ana|${token}`} limit 1`);
    assert.equal(rows.length, 0, name);
  }
  const erased = (await getOrder(tx, orders.a))!;
  assert.deepEqual([erased.erased, erased.name, erased.phone, erased.address, erased.notes, erased.internalNotes], [true, "", "", "", "", ""]);
  const listed = (await listOrders(tx, parseFilters({ de: october.from, ate: october.to }), today)).orders.find((o) => o.id === orders.a)!;
  assert.deepEqual([listed.erased, listed.totalCents], [true, 7800]);

  // Editar o pedido continua a ser possível, mas nunca lhe volta a pôr dados pessoais.
  const draft = parseDraft({ ...erased, items: erased.lines.map(({ id, quantity }) => ({ id, quantity })), name: "Volta", phone: ana.phone, address: "Rua", notes: "n", fee: "4,00", discount: "" });
  assert.deepEqual(await updateOrder(tx, orders.a, erased.version, draft), { ok: true });
  const after = (await getOrder(tx, orders.a))!;
  assert.deepEqual([after.erased, after.name, after.phone, after.address, after.notes], [true, "", "", "", ""]);
}));

test("exportar sem sessão é recusado antes de ler seja o que for", async () => {
  registerHooks({
    resolve: (specifier, context, next) => (specifier === "next/headers"
      ? { url: "data:text/javascript,export const cookies = async () => ({ get() {} }); export const headers = async () => new Headers();", shortCircuit: true } : next(specifier, context)),
  });
  const { GET } = await import("@/app/admin/exportar/[tipo]/route.ts" as string);
  for (const tipo of ["pedidos", "itens", "totais", "creditos", "outro"])
    await assert.rejects(GET(new Request("http://localhost/admin/exportar/x"), { params: Promise.resolve({ tipo }) }), (e: { digest?: string }) => /^NEXT_REDIRECT;.*\/admin\/entrar/.test(e.digest ?? ""));
});
