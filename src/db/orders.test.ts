/* Precisa de uma base de dados local com `npm run db:setup`. Não deixa nada gravado: cada teste corre numa
   transação que se desfaz, ou num esquema à parte que se apaga. */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { addDays, lisbonNow } from "../lib/dates.ts";
import { isOrderToken, randomOrderToken } from "./codes.ts";
import { defaultSettings } from "./settings.ts";
import { customerDiscount } from "../lib/pricing.ts";
import { confirmationMessage } from "../lib/messages.ts";
import type { CartRef } from "../lib/cart.ts";
import type { OrderAmounts } from "../lib/orders.ts";
import type { Tx } from "./index.ts";
import { isLocalDatabase } from "./local.ts";
import * as t from "./schema.ts";

const url = process.env.DATABASE_URL;
const options = { skip: !isLocalDatabase(url) && "sem base de dados local" };
const { db } = options.skip ? { db: null! } : await import("./index.ts");
const { changeStatus, createOrder, getOrder, listOrders, parseDraft, parseFilters, restoreOrder, savePayment, updateOrder } = await import("./orders.ts");
const { addMovement, balanceOf, setUseCredits } = await import("./credits.ts");
const { eraseCustomer, mergeCustomers } = await import("./customers.ts");
const { codeFrom, importLegacy } = await import("./legacy-import.ts");
const { setUserActive } = await import("./team.ts");
const { clearReminder, dayOrders, markPaid, markReminder, ordersLosingDelivery, readPlan, saveRoute, setDelivered } = await import("./agenda.ts");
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

const phone = "+351900000999";
async function fixture(tx: Tx) {
  const [user] = await tx.insert(t.users).values({ email: `${randomBytes(6).toString("hex")}@exemplo.pt`, name: "Teste", passwordHash: "x" }).returning();
  const [category] = await tx.select().from(t.categories).where(eq(t.categories.kind, "semanal"));
  const [size] = await tx.select().from(t.mealSizes).where(eq(t.mealSizes.code, "M"));
  const [dish] = await tx.select().from(t.weeklyMenuItems).where(eq(t.weeklyMenuItems.categoryId, category.id)).limit(1);
  const [zone, otherZone] = await tx.select().from(t.zones).orderBy(t.zones.id);
  await tx.update(t.priceTiers).set({ active: false }).where(eq(t.priceTiers.categoryId, category.id));
  await tx.update(t.priceTiers).set({ active: true, priceCents: 760 }).where(eq(t.priceTiers.quantity, 1));
  await tx.update(t.priceTiers).set({ active: true, priceCents: 7400 }).where(eq(t.priceTiers.quantity, 10));
  const ref: CartRef = { kind: "semanal", itemId: dish.id, sizeId: size.id };
  const draft = {
    items: [{ id: null as number | null, ref: ref as CartRef | undefined, quantity: 10 }], deliveryDate: addDays(lisbonNow().date, 3), name: "Conceição Ávila", phone, zoneId: zone.id,
    address: "", notes: "", internalNotes: "", fee: "4,00", discount: "1,00",
  };
  const token = randomOrderToken();
  const created = await createOrder(tx, parseDraft(draft), token, user.id);
  assert.ok("id" in created);
  const read = async () => (await getOrder(tx, created.id))!;
  const edit = { ...draft, items: [{ id: (await read()).lines[0].id, ref: undefined as CartRef | undefined, quantity: 10 }] };
  return { user, category, dish, otherZone, ref, draft, edit, token, id: created.id, read };
}

test("criar: totais do servidor, nasce confirmado e um toque duplo não cria dois", options, inTransaction(async (tx) => {
  const { user, draft, token, id, read } = await fixture(tx);
  const order = await read();
  assert.equal(order.status, "confirmado");
  assert.ok(isOrderToken(order.token) && order.token === token && token.startsWith(`${order.reference}-`)); // o link mostra o número
  for (const wrong of [order.reference, token.slice(0, -1), `${token}A`, token.replace("-", "")]) assert.equal(isOrderToken(wrong), false, wrong);
  assert.deepEqual(order.history.map((h) => [h.from, h.to, h.by]), [["criado", "confirmado", "Teste"], [null, "criado", "Teste"]]);
  assert.equal(order.history[0].at.getTime(), order.history[1].at.getTime());
  assert.equal(await tx.$count(t.orderNotices, eq(t.orderNotices.orderId, id)), 0);
  assert.deepEqual([order.amounts.subtotalCents, order.amounts.packDiscountCents, order.amounts.manualDiscountCents, order.amounts.totalCents], [7600, 200, 100, 7700]);
  assert.deepEqual(await createOrder(tx, parseDraft(draft), token, user.id), { id, reference: order.reference });

  const invalid = await createOrder(tx, parseDraft({ ...draft, items: [], name: " ", phone: "12", discount: "-1", zoneId: "1" }), "outro", user.id);
  assert.ok("errors" in invalid);
  assert.deepEqual(Object.keys(invalid.errors).sort(), ["discount", "items", "name", "phone", "zoneId"]);
}));

test("editar: a morada não muda valores e um item antigo mantém o preço", options, inTransaction(async (tx) => {
  const { category, ref, edit, otherZone, id, read } = await fixture(tx);
  await tx.update(t.priceTiers).set({ priceCents: 900 }).where(eq(t.priceTiers.quantity, 1));
  await tx.update(t.priceTiers).set({ active: false }).where(eq(t.priceTiers.quantity, 10));

  const before = await read();
  assert.deepEqual(await updateOrder(tx, id, before.version, parseDraft({ ...edit, address: "Rua Nova 1" })), { ok: true });
  const moved = await read();
  assert.equal(moved.address, "Rua Nova 1");
  assert.deepEqual(moved.amounts, before.amounts);

  // Quem ainda tem a versão antiga não grava por cima.
  assert.deepEqual(await updateOrder(tx, id, before.version, parseDraft(edit)), { ok: false, reason: "conflict" });

  // Mais um igual entra ao preço novo, numa linha à parte; o antigo fica como estava e o pacote recalcula-se.
  await updateOrder(tx, id, moved.version, parseDraft({ ...edit, items: [...edit.items, { id: null, ref, quantity: 1 }, { id: null, ref, quantity: 1 }], zoneId: otherZone.id }));
  const more = await read();
  assert.deepEqual(more.lines.map((l) => [l.unitPriceCents, l.quantity]), [[760, 10], [900, 2]]);
  assert.equal(more.amounts.packDiscountCents, 0);
  assert.equal(more.zoneName, otherZone.name);

  // Itens de outro pedido, fora do catálogo ou desconto acima do valor são recusados.
  const refused = async (patch: object) => {
    const r = await updateOrder(tx, id, more.version, parseDraft({ ...edit, ...patch }));
    return !r.ok && r.reason === "invalid" ? Object.keys(r.errors) : r;
  };
  assert.deepEqual(await refused({ items: [{ id: 2 ** 30, quantity: 1 }] }), ["items"]);
  assert.deepEqual(await refused({ items: [{ id: null, ref: { ...ref, itemId: 2 ** 30 }, quantity: 1 }] }), ["items"]);
  assert.deepEqual(await refused({ discount: "76,01" }), ["discount"]);
  await tx.update(t.categories).set({ active: false }).where(eq(t.categories.id, category.id));
  assert.deepEqual(await refused({ items: [{ id: null, ref, quantity: 1 }] }), ["items"]);
}));

test("mudar o telemóvel liga a outro cliente sem lhe mudar o nome", options, inTransaction(async (tx) => {
  const { edit, id, read } = await fixture(tx);
  const [other] = await tx.insert(t.customers).values({ phone: "+351900000998", name: "Nome guardado" }).returning();
  assert.deepEqual(await updateOrder(tx, id, (await read()).version, parseDraft({ ...edit, name: "Outro nome", phone: "900 000 998" })), { ok: true });
  const [row] = await tx.select().from(t.orders).where(eq(t.orders.id, id));
  assert.equal(row.customerId, other.id);
  assert.equal((await tx.select().from(t.customers).where(eq(t.customers.id, other.id)))[0].name, "Nome guardado");
}));

test("estados: conflito, anular, cancelar e repor", options, inTransaction(async (tx) => {
  const { user, id, read } = await fixture(tx);
  assert.deepEqual(await changeStatus(tx, id, "criado", "em_preparacao", user.id), { ok: false, current: "confirmado" });
  assert.equal((await changeStatus(tx, id, "confirmado", "cancelado", user.id)).ok, true);
  const restored = await restoreOrder(tx, id, user.id);
  assert.ok(restored.ok);
  assert.equal(restored.to, "confirmado");
  assert.deepEqual(await restoreOrder(tx, id, user.id), { ok: false, current: "confirmado" });
  assert.deepEqual((await read()).history.map((h) => h.to), ["confirmado", "cancelado", "confirmado", "criado"]);
}));

test("confirmar para outro dia: limpa a rota e o lembrete, recusa se o dia mudou e anular repõe tudo", options, inTransaction(async (tx) => {
  const { user, id, draft } = await fixture(tx);
  const row = async () => (await tx.select().from(t.orders).where(eq(t.orders.id, id)))[0];
  const customerId = (await row()).customerId!;
  await addMovement(tx, { customerId, kind: "atribuicao", source: "troca", amountCents: 1000, paid: null, note: null, key: randomUUID(), userId: user.id });
  await saveRoute(tx, draft.deliveryDate, [id]);
  await markReminder(tx, id, user.id);
  await changeStatus(tx, id, "confirmado", "criado", user.id);
  await setUseCredits(tx, id, true, user.id);
  const [from, to] = [draft.deliveryDate, addDays(draft.deliveryDate, 2)];

  // O mesmo dia: a rota e o lembrete ficam.
  const same = await changeStatus(tx, id, "criado", "confirmado", user.id, { from, to: from });
  assert.ok(same.ok);
  assert.ok((await row()).routePosition && (await row()).reminderSentAt);
  await changeStatus(tx, id, "confirmado", "criado", user.id);

  const moved = await changeStatus(tx, id, "criado", "confirmado", user.id, { from, to });
  assert.ok(moved.ok);
  assert.deepEqual(moved.day, { from, to });
  const after = await row();
  assert.deepEqual([after.status, after.deliveryDate, after.creditCents, after.routePosition, after.reminderSentAt, after.reminderUserId], ["confirmado", to, 1000, null, null, null]);

  // Quem tinha o dia antigo à frente não grava nada.
  assert.deepEqual(await changeStatus(tx, id, "confirmado", "criado", user.id, { from, to }), { ok: false, current: "confirmado", dayChanged: true });
  assert.equal((await row()).status, "confirmado");

  assert.ok((await changeStatus(tx, id, "confirmado", "criado", user.id, { from: to, to: from })).ok);
  const undone = await row();
  assert.deepEqual([undone.status, undone.deliveryDate, undone.creditCents], ["criado", from, 0]);
  assert.equal((await balanceOf(tx, customerId)).totalCents, 1000);
}));

test("entregar e desfazer: volta ao estado anterior e repetir não cria histórico", options, inTransaction(async (tx) => {
  const { user, id, read } = await fixture(tx);
  await changeStatus(tx, id, "confirmado", "em_preparacao", user.id);
  for (const delivered of [true, true, false, false]) assert.deepEqual(await setDelivered(tx, id, delivered, user.id), { ok: true });
  assert.deepEqual((await read()).history.map((h) => h.to), ["em_preparacao", "entregue", "em_preparacao", "confirmado", "criado"]);
  await changeStatus(tx, id, "em_preparacao", "cancelado", user.id);
  assert.deepEqual(await setDelivered(tx, id, true, user.id), { ok: false, current: "cancelado" });
  assert.deepEqual(await markPaid(tx, id, null), { ok: false, reason: "estado" });
}));

test("rota: só a partir de confirmado", options, inTransaction(async (tx) => {
  const { user, id, draft } = await fixture(tx);
  const row = async () => (await tx.select().from(t.orders).where(eq(t.orders.id, id)))[0];
  await changeStatus(tx, id, "confirmado", "criado", user.id);
  await saveRoute(tx, draft.deliveryDate, [id]);
  assert.equal((await row()).routePosition, null);
  assert.equal(await markReminder(tx, id, user.id), false);
  assert.deepEqual(await setDelivered(tx, id, true, user.id), { ok: false, current: "criado" });
  await changeStatus(tx, id, "criado", "confirmado", user.id);
  await saveRoute(tx, draft.deliveryDate, [id]);
  assert.ok((await row()).routePosition);
}));

test("cobrar: pede o método se faltar e repetir não muda nada", options, inTransaction(async (tx) => {
  const { id, read } = await fixture(tx);
  const [method] = await tx.select().from(t.paymentMethods).limit(1);
  assert.deepEqual(await markPaid(tx, id, null), { ok: false, reason: "metodo" });
  assert.deepEqual(await markPaid(tx, id, 2 ** 30), { ok: false, reason: "metodo" });
  assert.deepEqual(await markPaid(tx, id, method.id), { ok: true, previous: { status: "por_combinar", hadMethod: false, receivedCents: 0 } });
  assert.deepEqual(await markPaid(tx, id, null), { ok: true, previous: null });
  assert.deepEqual([(await read()).paymentStatus, (await read()).paymentMethodId, (await read()).paidOn], ["pago", method.id, lisbonNow().date]);
}));

test("rota e lembrete: gravam sem mudar a versão e mudar a data limpa-os", options, inTransaction(async (tx) => {
  const { user, id, draft, edit, read } = await fixture(tx);
  const more: number[] = [];
  for (let n = 0; n < 2; n++) {
    const created = await createOrder(tx, parseDraft(draft), randomOrderToken(), user.id);
    assert.ok("id" in created);
    more.push(created.id);
  }
  const mine = async () => (await dayOrders(tx, draft.deliveryDate)).filter((o) => [id, ...more].includes(o.id));
  const { version } = await read();
  // Ignora repetidos e ids de fora; o que falta na lista (id) vai para o fim.
  await saveRoute(tx, draft.deliveryDate, [more[1], 2 ** 30, more[1], more[0]]);
  const position = new Map((await mine()).map((o) => [o.id, o.routePosition!]));
  assert.deepEqual([position.get(more[1]), position.get(more[0])], [1, 2]);
  assert.ok(position.get(id)! > 2);

  assert.equal(await markReminder(tx, id, user.id), true);
  assert.equal((await mine()).find((o) => o.id === id)!.reminderBy, "Teste");
  assert.equal((await read()).version, version);
  await clearReminder(tx, id);
  assert.equal((await mine()).find((o) => o.id === id)!.reminderSentAt, null);
  await markReminder(tx, id, user.id);
  assert.equal(await markReminder(tx, id, user.id, new Date(Date.now() + 10 * 864e5)), false); // a entrega já passou

  await tx.update(t.orders).set({ dispatchedAt: new Date(), updatedAt: new Date(version) }).where(eq(t.orders.id, id));

  const moved = addDays(draft.deliveryDate, 1);
  assert.deepEqual(await updateOrder(tx, id, version, parseDraft({ ...edit, deliveryDate: moved })), { ok: true });
  const [row] = await tx.select().from(t.orders).where(eq(t.orders.id, id));
  assert.deepEqual([row.deliveryDate, row.routePosition, row.reminderSentAt, row.reminderUserId, row.dispatchedAt], [moved, null, null, null, null]);

  // Fechar o dia encontra os pedidos; os entregues não contam.
  const today = lisbonNow().date;
  const plan = (await readPlan(tx, today))!;
  const open = { ...plan, exceptions: [{ date: draft.deliveryDate, closed: false, capacity: 9 }] };
  const lost = async () => (await ordersLosingDelivery(tx, open, { ...plan, exceptions: [{ date: draft.deliveryDate, closed: true, capacity: null }] }, today)).flatMap((d) => d.orders.map((o) => o.id)).filter((o) => [id, ...more].includes(o));
  assert.deepEqual(await lost(), more);
  await setDelivered(tx, more[0], true, user.id);
  assert.deepEqual(await lost(), [more[1]]);
}));

test("agenda: um pedido de cliente apagado continua no dia, sem contactos nem lembrete", options, inTransaction(async (tx) => {
  const { user, id, draft } = await fixture(tx);
  await setDelivered(tx, id, true, user.id);
  const [{ customerId }] = await tx.select().from(t.orders).where(eq(t.orders.id, id));
  assert.deepEqual(await eraseCustomer(tx, customerId!), { ok: true });
  const found = (await dayOrders(tx, draft.deliveryDate)).find((o) => o.id === id)!;
  assert.deepEqual([found.name, found.phone, found.address], ["Cliente apagado", null, ""]);

  await setDelivered(tx, id, false, user.id); // desfazer continua a funcionar
  assert.equal(await markReminder(tx, id, user.id), false);
  const today = lisbonNow().date;
  const plan = (await readPlan(tx, today))!;
  const day = (closed: boolean) => ({ ...plan, exceptions: [{ date: draft.deliveryDate, closed, capacity: null }] });
  const lost = (await ordersLosingDelivery(tx, day(false), day(true), today)).flatMap((d) => d.orders).find((o) => o.id === id);
  assert.equal(lost?.phone, null);
}));

test("pagamento: pago regista a data, sair de pago limpa-a", options, inTransaction(async (tx) => {
  const { id, read } = await fixture(tx);
  await savePayment(tx, id, { status: "pago" });
  assert.equal((await read()).paidOn, lisbonNow().date);
  await savePayment(tx, id, { paidOn: "2026-07-01" });
  assert.deepEqual([(await read()).paymentStatus, (await read()).paidOn], ["pago", "2026-07-01"]);
  await savePayment(tx, id, { status: "a_cobrar" });
  assert.equal((await read()).paidOn, null);
}));

test("pesquisa por número, nome sem acentos e telemóvel parcial", options, inTransaction(async (tx) => {
  const { user, id } = await fixture(tx);
  await changeStatus(tx, id, "confirmado", "cancelado", user.id);
  const found = async (q: string) => (await listOrders(tx, parseFilters({ q }), lisbonNow().date)).orders.some((o) => o.id === id);
  for (const q of [String(id), `#${String(id).padStart(4, "0")}`, "conceicao", "AVILA conc", "900 000 999", "+351 900000999", "00351900000999", "0000999"]) assert.equal(await found(q), true, q);
  for (const q of [`#${id + 1}`, "%", "conceicao silva", "900000997"]) assert.equal(await found(q), false, q);
}));

const values = ({ amounts: a }: { amounts: OrderAmounts }) => [a.customerDiscountPercent, a.customerDiscountCents, a.packDiscountCents, a.manualDiscountCents, a.totalCents];

test("desconto do cliente: à mão, desligado, e a percentagem gravada vale sobre a de hoje", options, inTransaction(async (tx) => {
  const { user, ref, draft, id, read } = await fixture(tx);
  const customer = eq(t.customers.phone, phone);
  await tx.update(t.customers).set({ discountPercent: 10, companyName: "Clínica Exemplo" }).where(customer);
  const make = async (patch: object) => {
    const created = await createOrder(tx, parseDraft({ ...draft, ...patch }), randomUUID(), user.id);
    assert.ok("id" in created);
    return created.id;
  };
  const save = async (orderId: number, patch: object = {}) => {
    const { version, lines } = (await getOrder(tx, orderId))!;
    assert.deepEqual(await updateOrder(tx, orderId, version, parseDraft({ ...draft, items: lines.map((l) => ({ id: l.id, quantity: l.quantity })), ...patch })), { ok: true });
    return (await getOrder(tx, orderId))!;
  };
  assert.deepEqual(values((await getOrder(tx, await make({ applyDiscount: false })))!), [0, 0, 200, 100, 7700]);
  assert.deepEqual(values((await getOrder(tx, await make({})))!), [0, 0, 200, 100, 7700]); // página aberta antes de haver descontos
  const mine = await make({ applyDiscount: true });
  const saved = (await getOrder(tx, mine))!;
  assert.deepEqual([values(saved), saved.lines[0].unitPriceCents, saved.lines[0].customerDiscountCents], [[10, 760, 180, 100, 6960], 760, 76]);

  // A ficha muda: o pedido não, nem ao corrigir a morada, com a caixa ligada ou por dizer.
  await tx.update(t.customers).set({ discountPercent: 50 }).where(customer);
  assert.deepEqual((await save(mine, { address: "Rua Nova", applyDiscount: true })).amounts, saved.amounts);
  assert.deepEqual((await save(mine, { address: "Rua Velha" })).amounts, saved.amounts);
  // Um item novo entra com a percentagem do pedido.
  const lines = (await getOrder(tx, mine))!.lines;
  const more = await save(mine, { applyDiscount: true, items: [{ id: lines[0].id, quantity: 10 }, { id: null, ref, quantity: 1 }] });
  assert.deepEqual([values(more), more.lines.map((l) => l.customerDiscountCents)], [[10, 836, 180, 100, 7644], more.lines.map(() => 76)]);
  // Desligar, gravar, ligar e gravar passa à percentagem de hoje.
  assert.deepEqual(values(await save(mine, { applyDiscount: false })), [0, 0, 200, 100, 8460]);
  assert.deepEqual(values(await save(mine, { applyDiscount: true })), [50, 4180, 100, 100, 4380]);

  // Um pedido sem desconto só o recebe se a caixa for ligada, também quando o número é de um registo junto.
  assert.deepEqual(values(await save(id)), [0, 0, 200, 100, 7700]);
  const [keep] = await tx.insert(t.customers).values({ phone: "+351900000998", discountPercent: 15 }).returning();
  const [old] = await tx.select().from(t.customers).where(customer);
  await mergeCustomers(tx, keep.id, old.id);
  assert.equal((await read()).discountPercent, 15);
  const applied = await save(id, { applyDiscount: true });
  assert.deepEqual(values(applied), [15, 1140, 170, 100, 6590]); // 646 e 629 por unidade
  const text = confirmationMessage({ ...applied, totalCents: applied.amounts.totalCents }, defaultSettings.messages, "https://buefit.com");
  assert.match(text, /Total a pagar: 65,90/);
}));

test("aplicar e tirar o desconto num pedido com créditos: a diferença volta ao saldo", options, inTransaction(async (tx) => {
  const { user, edit, id, read } = await fixture(tx);
  const { customerId } = (await tx.select().from(t.orders).where(eq(t.orders.id, id)))[0];
  await addMovement(tx, { customerId: customerId!, kind: "atribuicao", source: "troca", amountCents: 7700, paid: null, note: null, key: randomUUID(), userId: user.id });
  await tx.update(t.customers).set({ discountPercent: 10 }).where(eq(t.customers.id, customerId!));
  await tx.update(t.orders).set({ phoneVerified: false }).where(eq(t.orders.id, id));
  await setUseCredits(tx, id, true, user.id);
  const state = async () => { const o = await read(); return [o.amounts.totalCents, o.creditCents, o.dueCents, (await balanceOf(tx, customerId!)).totalCents]; };
  const save = async (applyDiscount: boolean) => assert.ok((await updateOrder(tx, id, (await read()).version, parseDraft({ ...edit, useCredits: true, applyDiscount }), user.id)).ok);
  assert.deepEqual(await state(), [7700, 7700, 0, 0]);
  await save(true);
  assert.deepEqual(await state(), [6960, 6960, 0, 740]);
  await save(false);
  assert.deepEqual(await state(), [7700, 6960, 740, 740]); // como sempre, subir o total de um pedido confirmado não desconta mais créditos
}));

/* Verificação do formato antigo: ver codeChecksum em src/lib/legacy-orders.ts. */
const seal = (body: string) => `BF-${body}-${"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[[...body].reduce((s, c) => (s * 7 + c.charCodeAt(0)) % 36, 0)]}`;

test("importar um pedido antigo: preços antigos, ingredientes ligados e o que não se percebe", options, inTransaction(async (tx) => {
  const { user, draft } = await fixture(tx);
  const code = seal("W2641-2S1M-B1A2P3L-K1B2I1.3-D1-E2");
  assert.equal(codeFrom(`Olá! https://buefit.com/pedido.html?c=${code}&x=1 obrigado`), code);
  assert.equal(codeFrom(` ${code.toLowerCase()} `), code.toLowerCase());

  const read = await importLegacy(tx, `https://buefit.com/pedido.html?c=${code}`);
  assert.deepEqual(read.problems, []);
  assert.equal(read.repeatedWeek, null);
  assert.deepEqual(read.lines.map((l) => [l.item.kind, l.quantity, l.item.sizeName]), [["semanal", 2, "M"], ["propria", 1, "L"], ["poke", 1, null], ["simples", 1, null]]);
  const [dish, own, poke, dessert] = read.lines.map((l) => l.item);
  assert.ok(dish.menuItemId && dessert.productId);
  const linked = await tx.select().from(t.ingredients).where(inArray(t.ingredients.id, own.components.map((c) => c.ingredientId!)));
  assert.deepEqual(linked.map((i) => i.legacyCode).sort(), ["A2", "B1", "P3"]);
  const options = await tx.select().from(t.pokeOptions).where(inArray(t.pokeOptions.id, poke.components.map((c) => c.pokeOptionId!)));
  assert.deepEqual(options.map((o) => `${o.kind}:${o.legacyCode}`).sort(), ["base:B2", "ingrediente:I1", "ingrediente:I3", "tipo:K1"]);

  // Os preços de hoje mudam; o servidor volta a ler o código e mantém os antigos.
  await tx.update(t.priceTiers).set({ priceCents: 5000 }).where(eq(t.priceTiers.quantity, 1));
  const created = await createOrder(tx, parseDraft({ ...draft, discount: "", legacyCode: code, items: read.lines.map((l) => ({ id: null, legacy: l.index, quantity: l.quantity })) }), randomOrderToken(), user.id);
  assert.ok("id" in created);
  assert.deepEqual((await getOrder(tx, created.id))!.lines.map((l) => l.unitPriceCents), read.lines.map((l) => l.item.unitPriceCents));

  // Com o desconto do cliente, sobre os preços antigos.
  await tx.update(t.customers).set({ discountPercent: 10 }).where(eq(t.customers.phone, phone));
  const cheaper = await createOrder(tx, parseDraft({ ...draft, discount: "", applyDiscount: true, legacyCode: code, items: read.lines.map((l) => ({ id: null, legacy: l.index, quantity: l.quantity })) }), randomOrderToken(), user.id);
  assert.ok("id" in cheaper);
  const mine = (await getOrder(tx, cheaper.id))!;
  assert.deepEqual(mine.lines.map((l) => l.unitPriceCents), read.lines.map((l) => l.item.unitPriceCents));
  assert.deepEqual(mine.lines.map((l) => l.customerDiscountCents), read.lines.map((l) => customerDiscount(l.item, 10)));
  assert.ok(mine.lines.every((l) => l.customerDiscountCents > 0));

  const wrong = await importLegacy(tx, code.slice(0, -1) + (code.endsWith("0") ? "1" : "0"));
  assert.equal(wrong.lines.length, 4);
  assert.match(wrong.problems.join(), /verificação/);
  const unknown = await importLegacy(tx, seal("2S1M-X9"));
  assert.equal(unknown.lines.length, 1);
  assert.match(unknown.problems.join(), /X9/);

  // Chave repetida: avisa, e o prato fica só com o texto.
  const repeated = await importLegacy(tx, seal("W2648-S1M"));
  assert.equal(repeated.repeatedWeek, "2026-48");
  assert.equal(repeated.lines[0].item.menuItemId, null);
  assert.equal((await importLegacy(tx, seal("W2648-B1A2P3M"))).repeatedWeek, null);
  assert.deepEqual((await importLegacy(tx, "nada disto")).lines, []);
}));

test("o último utilizador ativo não se desativa, nem com dois pedidos ao mesmo tempo", options, async () => {
  /* Ligações que só veem cópias vazias destas duas tabelas, para não mexer nos utilizadores verdadeiros. */
  const schema = `teste_${randomBytes(6).toString("hex")}`;
  const pool = new pg.Pool({ connectionString: url, max: 4, options: `-c search_path=${schema}` });
  try {
    await pool.query(`create schema ${schema}; create table users (like public.users including all); create table sessions (like public.sessions including all)`);
    const own = drizzle(pool, { schema: t, casing: "snake_case" });
    const [a, b] = await own.insert(t.users).values([1, 2].map((n) => ({ email: `${n}@exemplo.pt`, name: String(n), passwordHash: "x" }))).returning();
    for (let round = 0; round < 10; round++) {
      await own.update(t.users).set({ active: true });
      const results = await Promise.all([setUserActive(own, a.id, false), setUserActive(own, b.id, false)]);
      assert.deepEqual(results.sort(), ["ok", "ultimo"]);
      assert.equal(await own.$count(t.users, eq(t.users.active, true)), 1);
    }
    await own.insert(t.sessions).values({ tokenHash: "x", userId: a.id, expiresAt: new Date(Date.now() + 1e6) });
    await setUserActive(own, a.id, true);
    await setUserActive(own, b.id, true);
    await setUserActive(own, a.id, false);
    assert.equal(await own.$count(t.sessions), 0);
  } finally {
    await pool.query(`drop schema if exists ${schema} cascade`);
    await pool.end();
  }
});
