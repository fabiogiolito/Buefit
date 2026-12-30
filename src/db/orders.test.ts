/* Precisa de uma base de dados local com `npm run db:setup`. Não deixa nada gravado: cada teste corre numa
   transação que se desfaz, ou num esquema à parte que se apaga. */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { after } from "node:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { addDays, lisbonNow } from "../lib/dates.ts";
import type { ItemRef } from "../lib/orders.ts";
import type { Tx } from "./index.ts";
import { isLocalDatabase } from "./local.ts";
import * as t from "./schema.ts";

const url = process.env.DATABASE_URL;
const options = { skip: !isLocalDatabase(url) && "sem base de dados local" };
const { db } = options.skip ? { db: null! } : await import("./index.ts");
const { changeStatus, createOrder, getOrder, listOrders, parseDraft, parseFilters, restoreOrder, savePayment, updateOrder } = await import("./orders.ts");
const { setUserActive } = await import("./team.ts");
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
  const ref: ItemRef = { kind: "semanal", menuItemId: dish.id, sizeId: size.id };
  const draft = {
    items: [{ id: null as number | null, ref: ref as ItemRef | undefined, quantity: 10 }], deliveryDate: addDays(lisbonNow().date, 3), name: "Conceição Ávila", phone, zoneId: zone.id,
    address: "", notes: "", internalNotes: "", fee: "4,00", discount: "1,00",
  };
  const token = randomBytes(16).toString("base64url");
  const created = await createOrder(tx, parseDraft(draft), token, user.id);
  assert.ok("id" in created);
  const read = async () => (await getOrder(tx, created.id))!;
  const edit = { ...draft, items: [{ id: (await read()).lines[0].id, ref: undefined as ItemRef | undefined, quantity: 10 }] };
  return { user, category, dish, otherZone, ref, draft, edit, token, id: created.id, read };
}

test("criar: totais do servidor, nasce recebido e um toque duplo não cria dois", options, inTransaction(async (tx) => {
  const { user, draft, token, id, read } = await fixture(tx);
  const order = await read();
  assert.equal(order.status, "recebido");
  assert.deepEqual(order.history.map((h) => [h.from, h.to, h.by]), [[null, "recebido", "Teste"]]);
  assert.deepEqual([order.amounts.subtotalCents, order.amounts.packDiscountCents, order.amounts.manualDiscountCents, order.amounts.totalCents], [7600, 200, 100, 7700]);
  assert.deepEqual(await createOrder(tx, parseDraft(draft), token, user.id), { id });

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
  assert.deepEqual(await refused({ items: [{ id: null, ref: { ...ref, menuItemId: 2 ** 30 }, quantity: 1 }] }), ["items"]);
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

test("estados: conflito, anular, arquivar e repor", options, inTransaction(async (tx) => {
  const { user, id, read } = await fixture(tx);
  assert.equal((await changeStatus(tx, id, "recebido", "aprovado", user.id)).ok, true);
  assert.deepEqual(await changeStatus(tx, id, "recebido", "em_preparacao", user.id), { ok: false, current: "aprovado" });
  assert.equal((await changeStatus(tx, id, "aprovado", "arquivado", user.id)).ok, true);
  const restored = await restoreOrder(tx, id, user.id);
  assert.ok(restored.ok);
  assert.equal(restored.to, "aprovado");
  assert.deepEqual(await restoreOrder(tx, id, user.id), { ok: false, current: "aprovado" });
  assert.deepEqual((await read()).history.map((h) => h.to), ["aprovado", "arquivado", "aprovado", "recebido"]);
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
  await changeStatus(tx, id, "recebido", "arquivado", user.id);
  const found = async (q: string) => (await listOrders(tx, parseFilters({ q }), lisbonNow().date)).orders.some((o) => o.id === id);
  for (const q of [String(id), `#${String(id).padStart(4, "0")}`, "conceicao", "AVILA conc", "900 000 999", "+351 900000999", "00351900000999", "0000999"]) assert.equal(await found(q), true, q);
  for (const q of [`#${id + 1}`, "%", "conceicao silva", "900000997"]) assert.equal(await found(q), false, q);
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
