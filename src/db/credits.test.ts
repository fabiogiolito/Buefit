/* Contra a base de dados local. Cada teste corre numa transação que se desfaz no fim e só mexe em linhas suas, para não
   bloquear os outros ficheiros de testes, que correm ao mesmo tempo. As corridas estão em src/server/orders.test.ts. */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { eq, sql } from "drizzle-orm";
import { lisbonNow } from "../lib/dates.ts";
import { euroInput } from "../lib/format.ts";
import type { CreditSource } from "../lib/credits.ts";
import type { OrderStatus } from "../lib/orders.ts";
import { randomOrderToken } from "./codes.ts";
import type { Tx } from "./index.ts";
import { isLocalDatabase } from "./local.ts";
import * as t from "./schema.ts";

const options = { skip: !isLocalDatabase() && "sem base de dados local" };
const { db } = options.skip ? { db: null! } : await import("./index.ts");
const { addMovement, anyCredits, balanceOf, listMovements, setUseCredits } = await import("./credits.ts");
const { changeStatus, createOrder, getOrder, listOrders, parseDraft, parseFilters, previewDraft, restoreOrder, savePayment, updateOrder } = await import("./orders.ts");
const { dayOrders, markPaid, setDelivered } = await import("./agenda.ts");
const { eraseCustomer, getCustomer, listCustomers, mergeCustomers } = await import("./customers.ts");
const { exportKinds } = await import("./export.ts");
const stats = await import("./stats.ts");
after(() => db?.$client.end());

class Rollback extends Error {}
const phones = { ana: "+351900000801", bruno: "+351900000802" };
const day = "2031-03-10";
const period = { from: "2031-03-01", to: "2031-03-31" };

async function fixture(tx: Tx) {
  const [user] = await tx.insert(t.users).values({ email: `${randomBytes(6).toString("hex")}@exemplo.pt`, name: "Teste", passwordHash: "x" }).returning();
  const [zone] = await tx.select().from(t.zones).orderBy(t.zones.id);
  const [product] = await tx.select().from(t.products).where(eq(t.products.active, true)).limit(1);
  const [method] = await tx.insert(t.paymentMethods).values({ name: "Teste MB Way" }).returning();
  const customers = await tx.insert(t.customers).values([{ phone: phones.ana, name: "Ana Créditos" }, { phone: phones.bruno, name: "Bruno Créditos" }]).returning();
  const [ana, bruno] = customers.map((c) => c.id);

  /* O total acerta-se com a taxa de entrega: o item é sempre o mesmo. */
  const [tier] = await tx.select().from(t.priceTiers).where(sql`${t.priceTiers.categoryId} = ${product.categoryId} and ${t.priceTiers.quantity} = 1`);
  const itemCents = tier.priceCents + product.extraCents;
  assert.ok(itemCents <= 500);
  const draft = (totalCents: number, phone = phones.ana) => ({ deliveryDate: day, name: "Nome", phone, zoneId: zone.id, address: "Rua 1", fee: euroInput(totalCents - itemCents), useCredits: true });
  const byHand = (totalCents: number, token = randomOrderToken(), patch: object = {}) =>
    createOrder(tx, parseDraft({ ...draft(totalCents), items: [{ id: null, ref: { kind: "simples", productId: product.id }, quantity: 1 }], ...patch }), token, user.id);
  /* Como os da loja: por confirmar, a querer usar créditos e ainda sem nada descontado. */
  const order = async (totalCents: number, to?: OrderStatus, phone = phones.ana) => {
    const created = await byHand(totalCents, undefined, { phone, useCredits: false });
    assert.ok("id" in created, JSON.stringify(created));
    await move(created.id, "confirmado", "criado");
    await setUseCredits(tx, created.id, true, user.id);
    if (to) await move(created.id, "criado", to);
    return created.id;
  };
  const read = async (id: number) => (await getOrder(tx, id))!;
  const edit = async (id: number, totalCents: number, phone?: string) => {
    const { version, lines } = await read(id);
    return updateOrder(tx, id, version, parseDraft({ ...draft(totalCents, phone), items: lines.map((l) => ({ id: l.id, quantity: l.quantity })) }), user.id);
  };
  const move = async (id: number, from: OrderStatus, to: OrderStatus) => {
    const result = await changeStatus(tx, id, from, to, user.id);
    assert.ok(result.ok);
    return result;
  };
  const add = (customerId: number, amountCents: number, source: CreditSource = "troca", kind: "atribuicao" | "retirada" = "atribuicao", key: string = randomUUID()) =>
    addMovement(tx, { customerId, kind, source, amountCents, paid: kind === "atribuicao" && source === "pago_antes" ? { methodId: method.id, receivedOn: "2031-03-05" } : null, note: "Motivo secreto", key, userId: user.id });
  const balance = async (id = ana) => {
    const b = await balanceOf(tx, id);
    assert.equal(b.tradeCents + b.prepaidCents, b.totalCents);
    return [b.tradeCents, b.prepaidCents];
  };
  /* créditos, troca, recebido, falta, situação */
  const money = async (id: number) => {
    const o = await read(id);
    return [o.creditCents, o.tradeCreditCents, o.receivedCents, o.dueCents, o.paymentStatus];
  };
  return { user, method, ana, bruno, byHand, order, read, edit, move, add, balance, money };
}

/* No fim de cada teste: o que está no pedido é a soma dos seus movimentos, por origem, e nenhum saldo é negativo. */
async function check(tx: Tx) {
  const wrong = await tx.execute(sql`select o.id from orders o left join credit_movements m on m.order_id = o.id where o.delivery_date = ${day} group by o.id
    having o.credit_cents <> -coalesce(sum(m.amount_cents), 0) or o.trade_credit_cents <> -coalesce(sum(m.amount_cents) filter (where m.source = 'troca'), 0)`);
  assert.deepEqual(wrong.rows, []);
  const negative = await tx.execute(sql`select customer_id from credit_movements where customer_id is not null group by customer_id, source having sum(amount_cents) < 0`);
  assert.deepEqual(negative.rows, []);
}

const scenario = (name: string, run: (tx: Tx, f: Awaited<ReturnType<typeof fixture>>) => Promise<void>) => test(name, options, async () => {
  await db.transaction(async (tx) => {
    await run(tx, await fixture(tx));
    await check(tx);
    throw new Rollback();
  }).catch((error) => {
    if (!(error instanceof Rollback)) throw error;
  });
});

scenario("confirmar: desconta uma vez, com cobertura parcial, total e sem saldo, também direto para entregue", async (tx, f) => {
  await f.add(f.ana, 1000);
  await f.add(f.ana, 5000, "pago_antes");
  assert.equal(await anyCredits(tx), true);

  const first = await f.order(4000);
  assert.deepEqual(await f.money(first), [0, 0, 0, 4000, "por_combinar"]); // por confirmar, sem desconto
  const confirmed = await f.move(first, "criado", "confirmado");
  assert.deepEqual(confirmed.credits, { beforeCents: 0, afterCents: 4000, dueCents: 0 });
  assert.deepEqual(await f.money(first), [4000, 1000, 0, 0, "pago"]);
  assert.equal((await f.read(first)).paidOn, lisbonNow().date);
  assert.deepEqual(await f.balance(), [0, 2000]);
  assert.deepEqual(await changeStatus(tx, first, "criado", "confirmado", f.user.id), { ok: false, current: "confirmado" }); // um segundo toque
  await f.move(first, "confirmado", "em_preparacao");
  assert.equal((await listMovements(tx, f.ana)).length, 4); // avançar não desconta outra vez

  const second = await f.order(3000);
  assert.deepEqual(await setDelivered(tx, second, true, f.user.id), { ok: false, current: "criado" }); // por confirmar, não está na rota
  assert.deepEqual((await f.move(second, "criado", "entregue")).credits, { beforeCents: 0, afterCents: 2000, dueCents: 1000 });
  assert.deepEqual(await setDelivered(tx, second, true, f.user.id), { ok: true });
  assert.deepEqual(await f.money(second), [2000, 0, 0, 1000, "por_combinar"]);

  const third = await f.order(3000, "confirmado");
  assert.deepEqual(await f.money(third), [0, 0, 0, 3000, "por_combinar"]);
  await f.add(f.ana, 500);
  assert.deepEqual(await f.money(await f.order(3000, "confirmado", phones.bruno)), [0, 0, 0, 3000, "por_combinar"]);
  assert.deepEqual(await f.balance(), [500, 0]);
});

scenario("à mão: nasce confirmado e desconta ao gravar; repetir o envio não desconta outra vez", async (tx, f) => {
  await f.add(f.ana, 1000);
  await f.add(f.ana, 500, "pago_antes");
  const token = randomOrderToken();
  const created = await f.byHand(4000, token);
  assert.ok("id" in created);
  assert.deepEqual(created.credits, { beforeCents: 0, afterCents: 1500, dueCents: 2500 });
  assert.deepEqual([await f.money(created.id), await f.balance()], [[1500, 1000, 0, 2500, "por_combinar"], [0, 0]]);

  await f.add(f.ana, 3000);
  assert.deepEqual(await f.byHand(4000, token), { id: created.id, reference: created.reference });
  assert.deepEqual([await f.money(created.id), await f.balance()], [[1500, 1000, 0, 2500, "por_combinar"], [3000, 0]]);
  assert.equal((await f.read(created.id)).history.length, 2);

  const plain = await f.byHand(1000, undefined, { useCredits: false });
  assert.ok("id" in plain && !("credits" in plain));
  assert.deepEqual([await f.money(plain.id), await f.balance()], [[0, 0, 0, 1000, "por_combinar"], [3000, 0]]);

  const covered = await f.byHand(3000);
  assert.ok("id" in covered);
  assert.deepEqual([await f.money(covered.id), await f.balance()], [[3000, 3000, 0, 0, "pago"], [0, 0]]);
});

scenario("cancelar a partir de cada estado devolve os créditos, e repor volta ao mesmo", async (tx, f) => {
  await f.add(f.ana, 1000);
  for (const status of ["criado", "confirmado", "em_preparacao", "entregue"] as const) {
    const id = await f.order(4000, status === "criado" ? undefined : status);
    const [before, balance] = [await f.money(id), await f.balance()];
    await f.move(id, status, "cancelado");
    assert.deepEqual([await f.money(id), await f.balance()], [[0, 0, 0, 4000, "por_combinar"], [1000, 0]], status);
    const restored = await restoreOrder(tx, id, f.user.id);
    assert.ok(restored.ok && restored.to === status);
    assert.deepEqual([await f.money(id), await f.balance()], [before, balance], status);
    await f.move(id, status, "cancelado");
  }
});

scenario("um pedido já pago em dinheiro não desconta nada", async (tx, f) => {
  await f.add(f.ana, 9000);
  const id = await f.order(4000);
  await savePayment(tx, id, { status: "pago", methodId: f.method.id });
  await f.move(id, "criado", "confirmado");
  assert.deepEqual(await f.money(id), [0, 0, 4000, 0, "pago"]);
});

scenario("cancelar, repor e anular, com dinheiro recebido e com o saldo já gasto", async (tx, f) => {
  await f.add(f.ana, 600);
  await f.add(f.ana, 400, "pago_antes");
  const id = await f.order(4000, "confirmado");
  await savePayment(tx, id, { status: "pago", methodId: f.method.id });
  assert.deepEqual(await f.money(id), [1000, 600, 3000, 0, "pago"]);

  const cancelled = await f.move(id, "confirmado", "cancelado");
  assert.deepEqual(cancelled.credits, { beforeCents: 1000, afterCents: 0, dueCents: 1000 });
  assert.deepEqual(await f.money(id), [0, 0, 3000, 1000, "a_cobrar"]);
  assert.deepEqual(await f.balance(), [600, 400]); // cada parte à sua origem

  assert.ok((await restoreOrder(tx, id, f.user.id)).ok);
  assert.deepEqual(await f.money(id), [1000, 600, 3000, 0, "pago"]);

  await f.move(id, "confirmado", "criado"); // anular
  await f.add(f.ana, 600, "troca", "retirada");
  await f.move(id, "criado", "confirmado");
  assert.deepEqual(await f.money(id), [400, 0, 3000, 600, "a_cobrar"]);
  assert.deepEqual(await f.balance(), [0, 0]);
});

scenario("editar depois de confirmado: desce, sobe, usa mais e recusa o número de outro cliente", async (tx, f) => {
  await f.add(f.ana, 1000);
  await f.add(f.ana, 4000, "pago_antes");
  const id = await f.order(4000);
  assert.deepEqual(await f.edit(id, 4000, phones.bruno), { ok: true }); // antes de confirmar pode-se
  assert.equal((await f.read(id)).balanceCents, 0);
  await f.edit(id, 4000);
  await f.move(id, "criado", "confirmado");

  assert.deepEqual(await f.edit(id, 2500), { ok: true, credits: { beforeCents: 4000, afterCents: 2500, dueCents: 0 } });
  assert.deepEqual([await f.money(id), await f.balance()], [[2500, 1000, 0, 0, "pago"], [0, 2500]]);
  await f.edit(id, 800);
  assert.deepEqual([await f.money(id), await f.balance()], [[800, 800, 0, 0, "pago"], [200, 4000]]);
  await f.edit(id, 3000);
  assert.deepEqual(await f.money(id), [800, 800, 0, 2200, "por_combinar"]);

  assert.equal((await setUseCredits(tx, id, true, f.user.id))?.credits.afterCents, 3000);
  assert.deepEqual([await f.money(id), await f.balance()], [[3000, 1000, 0, 0, "pago"], [0, 2000]]);
  const { version } = await f.read(id);
  assert.equal((await setUseCredits(tx, id, true, f.user.id))?.version, version); // repetir não muda nada

  for (const phone of [phones.bruno, "+351900000803"]) {
    const refused = await f.edit(id, 3000, phone);
    assert.ok(!refused.ok && refused.reason === "invalid" && /outro cliente/.test(refused.errors.phone!));
  }
  const saved = await f.read(id);
  const preview = await previewDraft(tx, id, parseDraft({ ...saved, items: saved.lines.map((l) => ({ id: l.id, quantity: 1 })), phone: phones.bruno, fee: "4,00", discount: "" }));
  assert.match(preview.errors.phone!, /outro cliente/);

  await setUseCredits(tx, id, false, f.user.id);
  assert.deepEqual([await f.money(id), await f.balance()], [[0, 0, 0, 3000, "por_combinar"], [1000, 4000]]);
  assert.deepEqual(await f.edit(id, 3000, phones.bruno), { ok: true });
});

scenario("sem créditos, um pedido pago cujo total sobe fica por cobrar a diferença; se descer continua pago", async (tx, f) => {
  const id = await f.order(4000, "confirmado");
  await savePayment(tx, id, { status: "pago", methodId: f.method.id });
  await f.edit(id, 3500);
  assert.deepEqual(await f.money(id), [0, 0, 4000, 0, "pago"]);
  await f.edit(id, 4500);
  assert.deepEqual(await f.money(id), [0, 0, 4000, 500, "a_cobrar"]);

  // Cobrar a diferença e desfazer volta aos 40 € recebidos e 5 € em falta.
  const charged = await markPaid(tx, id, null);
  assert.deepEqual(charged, { ok: true, previous: { status: "a_cobrar", hadMethod: true, receivedCents: 4000 } });
  assert.deepEqual(await f.money(id), [0, 0, 4500, 0, "pago"]);
  assert.equal(await savePayment(tx, id, { status: "a_cobrar", receivedCents: 4500 }), null);
  await savePayment(tx, id, { status: "a_cobrar", receivedCents: 4000 });
  assert.deepEqual(await f.money(id), [0, 0, 4000, 500, "a_cobrar"]);
});

scenario("cobrar o resto e desfazer; o que está todo pago com créditos não se marca por cobrar", async (tx, f) => {
  await f.add(f.ana, 1000);
  const id = await f.order(4000, "confirmado");
  assert.deepEqual(await markPaid(tx, id, f.method.id), { ok: true, previous: { status: "por_combinar", hadMethod: false, receivedCents: 0 } });
  assert.deepEqual(await f.money(id), [1000, 1000, 3000, 0, "pago"]);
  await savePayment(tx, id, { status: "por_combinar", receivedCents: 0, methodId: null });
  assert.deepEqual(await f.money(id), [1000, 1000, 0, 3000, "por_combinar"]);

  await f.add(f.ana, 3000);
  await setUseCredits(tx, id, true, f.user.id);
  assert.equal(await savePayment(tx, id, { status: "a_cobrar" }), null);
  const shown = (await dayOrders(tx, day)).find((o) => o.id === id)!;
  assert.deepEqual([shown.creditCents, shown.receivedCents], [4000, 0]);
});

scenario("listas: o saldo só acompanha os pedidos por confirmar que querem usar créditos", async (tx, f) => {
  await f.add(f.ana, 1000);
  const waiting = await f.order(4000);
  const done = await f.order(500, "confirmado");
  const listed = (await listOrders(tx, parseFilters({ de: day, ate: day }), day)).orders;
  assert.deepEqual([waiting, done].map((id) => listed.find((o) => o.id === id)!.balanceCents), [500, 0]);
  const found = await listCustomers(tx, { search: "creditos", sort: "ultima", ascending: false, only: null, credits: true, discount: false, zoneId: null, page: 1 }, day, 45);
  assert.deepEqual([found.counts.all, found.customers.map((c) => [c.id, c.balanceCents])], [1, [[f.ana, 500]]]);
});

scenario("atribuir e retirar: a mesma chave grava uma vez e nenhuma origem fica negativa", async (tx, f) => {
  const key = randomUUID();
  for (let i = 0; i < 2; i++) assert.deepEqual(await f.add(f.ana, 1000, "troca", "atribuicao", key), { ok: true });
  assert.deepEqual(await f.add(f.ana, 2000, "troca", "atribuicao", key), { ok: false, reason: "other" });
  await f.add(f.ana, 3000, "pago_antes");
  assert.deepEqual(await f.balance(), [1000, 3000]);
  const refused = await f.add(f.ana, 1001, "troca", "retirada");
  assert.ok(!refused.ok && refused.reason === "balance" && refused.balance.tradeCents === 1000);
  assert.deepEqual(await f.add(f.ana, 1000, "troca", "retirada"), { ok: true });
  assert.deepEqual(await f.balance(), [0, 3000]);
  assert.deepEqual(await f.add(2 ** 30, 1000), { ok: false, reason: "missing" });
});

scenario("juntar soma os saldos; apagar perde o saldo, não deixa rasto e a receita não muda", async (tx, f) => {
  await f.add(f.ana, 1000);
  await f.add(f.bruno, 500);
  await f.add(f.bruno, 2000, "pago_antes");
  const id = await f.order(3000, "entregue", phones.bruno);
  await f.add(f.bruno, 700, "pago_antes");
  assert.equal(await mergeCustomers(tx, f.ana, f.bruno), 1);
  assert.deepEqual(await f.balance(), [1000, 700]);
  assert.deepEqual(await f.add(f.bruno, 100), { ok: false, reason: "missing" });
  await setUseCredits(tx, id, true, f.user.id);
  assert.deepEqual(await f.money(id), [3000, 1000, 0, 0, "pago"]);

  const read = async () => [await stats.periodTotals(tx, period), await stats.totalsByMethod(tx, period), await stats.creditLoads(tx, period)];
  const before = await read();
  assert.deepEqual(await eraseCustomer(tx, f.ana), { ok: true });
  assert.deepEqual(await read(), before);
  for (const table of ["credit_movements", "customers", "orders"]) {
    const { rows } = await tx.execute(sql`select 1 from ${sql.identifier(table)} x where x::text ~ 'Motivo secreto|900000801|900000802|Créditos' limit 1`);
    assert.equal(rows.length, 0, table);
  }
  assert.equal(await tx.$count(t.creditMovements, sql`customer_id in (${f.ana}, ${f.bruno})`), 0);

  // Já não há a quem devolver: os créditos ficam, e só descem com o total.
  assert.equal(await setUseCredits(tx, id, false, f.user.id), null);
  await f.move(id, "entregue", "cancelado");
  await f.move(id, "cancelado", "entregue");
  assert.deepEqual(await f.money(id), [3000, 1000, 0, 0, "pago"]);
  await f.edit(id, 2500);
  assert.deepEqual(await f.money(id), [2500, 1000, 0, 0, "pago"]);
  await f.edit(id, 2800);
  assert.deepEqual(await f.money(id), [2500, 1000, 0, 300, "por_combinar"]);
});

scenario("estatísticas: cobrado + pagos antes + a cobrar = receita em todas as vistas, sem os créditos de troca", async (tx, f) => {
  const all = async () => {
    const parts = { total: [await stats.periodTotals(tx, period)], days: await stats.totalsByTime(tx, period, "dia"), methods: await stats.totalsByMethod(tx, period), zones: await stats.totalsByZone(tx, period, { from: "2031-02-01", to: "2031-02-28" }) };
    for (const [name, list] of Object.entries(parts)) for (const m of list) {
      assert.equal(m.paidCents + m.prepaidCents + m.dueCents, m.totalCents, name);
      assert.equal(m.subtotalCents - m.discountCents - m.tradeCents + m.feeCents, m.totalCents, name);
    }
    const sums = Object.values(parts).map((list) => ["totalCents", "tradeCents", "paidCents", "prepaidCents", "dueCents"].map((k) => list.reduce((s, m) => s + m[k as "totalCents"], 0)));
    for (const s of sums) assert.deepEqual(s, sums[0]);
    return { sums: sums[0], methods: parts.methods.map((m) => [m.id, m.name, m.totalCents]) };
  };
  const plain = await f.order(2000, "confirmado"); // sem saldo
  await savePayment(tx, plain, { status: "pago", methodId: f.method.id });
  await f.order(1000, "confirmado", phones.bruno);
  await f.order(7000, undefined, phones.bruno); // por confirmar, não conta
  const before = await all();
  assert.deepEqual(before.sums, [3000, 0, 2000, 0, 1000]);
  await f.add(f.ana, 1500);
  await f.add(f.ana, 4000, "pago_antes");
  assert.deepEqual(await all(), before); // atribuir não muda nada

  await f.order(3000, "confirmado"); // 15 € de troca e 15 € pagos antes
  const partial = await f.order(5000, "confirmado"); // 25 € pagos antes e 25 € por cobrar
  await savePayment(tx, partial, { status: "a_cobrar", methodId: f.method.id });
  const { sums, methods } = await all();
  assert.deepEqual(sums, [9500, 1500, 2000, 4000, 3500]);
  assert.deepEqual(methods, [[f.method.id, "Teste MB Way", 7000], [-1, "Só créditos", 1500], [null, "Por combinar", 1000]]);
  const split = await stats.methodsByTime(tx, period, "mes", [f.method.id, -1, 0]);
  assert.deepEqual(new Map(split.map((s) => [s.methodId, s.totalCents])), new Map([[f.method.id, 7000], [-1, 1500], [0, 1000]]));

  await f.add(f.ana, 2000, "pago_antes");
  await f.add(f.ana, 500, "pago_antes", "retirada"); // hoje, fora deste período
  assert.deepEqual(await stats.creditLoads(tx, period), { methods: [{ id: f.method.id, name: "Teste MB Way", loads: 2, totalCents: 6000 }], totalCents: 6000, withdrawnCents: 0 });
  const profile = await getCustomer(tx, f.ana, day, 45);
  assert.ok(profile?.mergedInto === null);
  assert.deepEqual([profile.totalCents, profile.paidCents, profile.prepaidCents, profile.dueCents, profile.tradeCents, profile.balanceCents, profile.orders], [8500, 2000, 4000, 2500, 1500, 1500, 3]);

  const table = async (kind: keyof typeof exportKinds) => (await exportKinds[kind](tx, period)).slice(1).trimEnd().split("\r\n").map((line) => line.split(";"));
  const cents = (value: string) => Number(value.replace(",", ""));
  const [head, ...orders] = await table("pedidos");
  assert.deepEqual(head.slice(-3), ['"Créditos de troca"', '"Créditos pagos antes"', '"Desconto do cliente"']);
  const column = (name: string) => orders.reduce((sum, row) => sum + cents(row[head.indexOf(`"${name}"`)]), 0);
  assert.deepEqual([column("Total"), column("Créditos de troca"), column("Créditos pagos antes")], [11000, -1500, 4000]);
  assert.equal(orders.filter((row) => row.includes('"Só créditos"')).length, 1);
  const totals = await table("totais");
  for (const name of ["Período", "Dia", "Mês", "Método", "Zona"]) {
    const sum = (i: number) => totals.filter((row) => row[0] === `"${name}"`).reduce((s, row) => s + cents(row[i]), 0);
    assert.deepEqual([sum(7) + sum(8) + sum(11), sum(9), sum(10)], [9500, 9500, -1500], name);
  }
  const credits = await table("creditos");
  assert.deepEqual(credits.slice(1).map((row) => [row[0], cents(row[4]), row[8]]), [["05/03/2031", 4000, '"Teste MB Way"'], ["05/03/2031", 2000, '"Teste MB Way"']]);
  assert.doesNotMatch(await exportKinds.creditos(tx, { from: "2026-01-01", to: "2031-12-31" }), /Motivo secreto/);
});
