/* Contra uma base de dados à parte, criada se faltar: a do .env.local com o sufixo _test. Só no Postgres local. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test, { after, before, describe } from "node:test";
import { eq, sql } from "drizzle-orm";
import { addDays, lisbonInstant, lisbonNow } from "@/lib/dates";
import { euroInput } from "@/lib/format";
import { resolveCart, shopData, type CartEntry } from "@/lib/cart";
import type { OrderView } from "@/db/orders";
import type { OrderInput, OrderResult } from "./orders";

const source = /@?(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "") ? process.env.DATABASE_URL : undefined;

describe("pedidos da loja", { skip: !source && "sem Postgres local em DATABASE_URL" }, async () => {
  if (!source) return;
  const url = new URL(source);
  if (!url.pathname.endsWith("_test")) url.pathname += "_test";
  process.env.DATABASE_URL = url.href;

  const { db } = await import("@/db");
  const t = await import("@/db/schema");
  const login = await import("@/db/customer-login");
  const { createCustomer, eraseCustomer, getCustomer, mergeCustomers, updateCustomer } = await import("@/db/customers");
  const { listAddresses, MAX_ADDRESSES, removeAddress, saveAddress, setDefaultAddress } = await import("@/db/addresses");
  const { addMovement, balanceOf } = await import("@/db/credits");
  const { changeStatus, freeReference, getOrder, listOrders, parseDraft, parseFilters, updateOrder } = await import("@/db/orders");
  const { setStopped } = await import("@/db/notices");
  const { createOrder, getPublicOrder } = await import("./orders");
  const { moveOrders } = await import("./move-orders");
  const { readActiveMenu, readCatalog } = await import("./catalog");
  const { getDeliveryDays } = await import("./delivery");
  const { readPaymentMethods, readSettings, readZones } = await import("./settings");

  let order: Omit<OrderInput, "key" | "phone" | "date">;
  let days: string[];
  let phones = 910000000;
  let ips = 0;
  const send = (changes: Partial<OrderInput> = {}, ip = `ip-${ips++}`, token: string | null = null) =>
    createOrder({ ...order, date: days[0], key: randomUUID(), phone: String(phones++), ...changes }, ip, token);
  const redeem = (challenge: string, code: string) => db.transaction((tx) => login.useCode(tx, challenge, code));
  const reserve = async (phone: string, ip = `ip-${ips++}`) => (await login.reserveCode(db, phone, ip, 1000))!;
  const pickIds = async (token: string) => { const { id, publicId } = (await login.customerBySession(db, token))!; return { token, id, publicId }; };
  /* Entra como na loja e devolve a sessão e o cliente. */
  const enter = async (phone: string) => {
    const { challenge, code } = await reserve(phone);
    const result = await redeem(challenge, code);
    assert.ok(result.ok);
    return pickIds(result.token);
  };
  const row = async (id: number) => (await db.select().from(t.customers).where(eq(t.customers.id, id)))[0];
  const orderRow = async (result: OrderResult) => (await db.select().from(t.orders).where(eq(t.orders.token, result.ok ? result.token : "")))[0];
  const today = lisbonNow().date;
  let menuId: number;
  const setMenu = (startsOn: string, endsOn: string) => db.update(t.weeklyMenus).set({ startsOn, endsOn, ordersFrom: lisbonInstant(startsOn, "00:00") }).where(eq(t.weeklyMenus.id, menuId));
  const allDays = () => setMenu(addDays(today, -1), addDays(today, 60));
  const freeDays = () => db.update(t.orders).set({ status: "cancelado" });
  const reasons = (results: OrderResult[]) => results.map((r) => (r.ok ? "ok" : r.reason)).sort();
  const setNotices = (on: boolean) => { const value = { confirmed: on, onTheWay: false }; return db.insert(t.settings).values({ key: "notices", value }).onConflictDoUpdate({ target: t.settings.key, set: { value } }); };
  const total = async () => db.$count(t.orders);

  before(async () => {
    for (const script of ["migrate", "seed"]) execFileSync(process.execPath, [`scripts/${script}.ts`], { env: process.env });
    await db.execute(sql`truncate orders, customers, order_attempts, customer_sessions, login_codes, code_failures restart identity cascade`);
    await db.update(t.deliveryRules).set({ weekdays: [1, 2, 3, 4, 5, 6, 7], dailyCapacity: 3, horizonDays: 45 });
    days = (await getDeliveryDays()).filter((d) => d.available).map((d) => d.date);

    /* Um só menu publicado, com todos os dias da loja; os testes do intervalo mudam-no e repõem-no. */
    const menus = await db.select().from(t.weeklyMenus).orderBy(t.weeklyMenus.id);
    menuId = menus.at(-1)!.id;
    await db.update(t.weeklyMenus).set({ status: "rascunho" });
    await allDays();
    await db.update(t.weeklyMenus).set({ status: "publicado" }).where(eq(t.weeklyMenus.id, menuId));

    const shop = shopData(await readCatalog(db), await readActiveMenu(db, new Date()), (await readSettings(db)).poke);
    const [zone] = await readZones(db);
    const [size] = shop.sizes;
    const [week, dessert] = [shop.categories.find((c) => c.kind === "semanal")!, shop.categories.find((c) => c.kind === "simples" && !c.weekly)!];
    const [base, side, protein] = shop.ingredientCategories;
    const entries: CartEntry[] = [
      { ref: { kind: "semanal", itemId: week.items[0].id, sizeId: size.id }, quantity: 10 },
      { ref: { kind: "propria", ingredientIds: [base.ingredients[0].id, side.ingredients[0].id, protein.ingredients[0].id], sizeId: size.id }, quantity: 1 },
      { ref: { kind: "poke", typeId: shop.poke.types[0].id, baseId: shop.poke.bases[0].id, ingredientIds: shop.poke.ingredients.slice(0, 6).map((i) => i.id) }, quantity: 2 },
      { ref: { kind: "simples", productId: dessert.items[0].id }, quantity: 1 },
    ];
    order = {
      entries, name: "Maria Teste Apelido", address: "Rua Secreta 12", notes: "Campainha avariada", zoneId: zone.id, unconfirmed: false, methodId: (await readPaymentMethods(db))[0].id, useCredits: false, seenCustomerId: null, notices: false,
      seenTotalCents: resolveCart(entries, shop).totals.totalCents + zone.feeCents,
    };
  });
  after(() => db.$client.end());

  test("grava a cópia completa e a página pública não revela contactos", async () => {
    const result = await send({ phone: "911 832 176" });
    assert.ok(result.ok);
    const shown = await getPublicOrder(result.token);
    assert.equal(shown?.firstName, "Maria");
    assert.equal(shown.totalCents, order.seenTotalCents);
    assert.deepEqual(shown.items.map((i) => i.components.length), [0, 3, 8, 0]);
    assert.ok(shown.discountCents > 0 && shown.packs.length === 1);
    assert.equal(shown.manualDiscountCents, 0);
    assert.doesNotMatch(JSON.stringify(shown), /911|Secreta|Campainha|Apelido/);
    const history = await db.select().from(t.orderStatusHistory).where(eq(t.orderStatusHistory.orderId, (await orderRow(result)).id));
    assert.deepEqual(history.map((h) => [h.fromStatus, h.toStatus]), [[null, "criado"]]);
    assert.equal(await getPublicOrder("x"), null);
  });

  test("o admin lê e edita um pedido da loja, e a página pública separa o desconto manual do de pacotes", async () => {
    const result = await send({ date: days[9], phone: "912000001" });
    assert.ok(result.ok);
    const { id: orderId } = await orderRow(result);
    const read = async () => (await getOrder(db, orderId))!;
    const view = await read();
    const before = (await getPublicOrder(result.token))!;
    assert.deepEqual([view.status, view.name, view.phone, view.address, view.notes, view.deliveryDate], ["criado", order.name, "+351912000001", order.address, order.notes, days[9]]);
    assert.equal(view.amounts.totalCents, order.seenTotalCents);
    assert.deepEqual(view.lines.map((l) => [l.name, l.quantity, l.unitPriceCents]), before.items.map((i) => [i.name, i.quantity, i.unitPriceCents]));

    const draft = parseDraft({ ...view, items: view.lines.map(({ id, quantity }) => ({ id, quantity })), fee: euroInput(view.amounts.feeCents), discount: "5,00" });
    assert.deepEqual(await db.transaction((tx) => updateOrder(tx, view.id, view.version, draft)), { ok: true });
    const after = (await getPublicOrder(result.token))!;
    assert.deepEqual([after.manualDiscountCents, after.discountCents, after.totalCents], [500, before.discountCents + 500, before.totalCents - 500]);
    assert.deepEqual(after.packs, before.packs);
  });

  test("créditos: a loja responde igual com e sem saldo, e a página pública não o revela", async () => {
    const grant = (customerId: number, amountCents: number, key: string = randomUUID()) =>
      db.transaction((tx) => addMovement(tx, { customerId, kind: "atribuicao", source: "troca", amountCents, paid: null, note: "Segredo da equipa", key, userId: null }));
    const [rich] = await db.insert(t.customers).values({ phone: "+351915000001" }).returning();
    assert.deepEqual(await grant(rich.id, 123456), { ok: true });
    const results = [];
    for (const phone of ["915000001", "915000002"]) results.push(await send({ phone, date: days[16], useCredits: true }));
    assert.deepEqual(results.map((r) => Object.keys(r).sort()), [["ok", "token"], ["ok", "token"]]);
    const [first, second] = await Promise.all(results.map((r) => getPublicOrder(r.ok ? r.token : "")));
    const same = (o: typeof first) => ({ ...o, reference: "", items: o!.items.map(({ name, quantity }) => [name, quantity]) });
    assert.deepEqual(same(first), same(second));
    assert.deepEqual([first!.useCredits, first!.creditCents], [false, 0]); // sem sessão não se usam
    assert.doesNotMatch(JSON.stringify(first), /123456|Segredo|balance/i);

    // Uma página aberta antes desta versão não envia os campos novos.
    const old = await createOrder({ ...order, useCredits: undefined, seenCustomerId: undefined, date: days[17], key: randomUUID(), phone: "915000003" }, "ip-antigo", null);
    assert.ok(old.ok);
    assert.equal((await getPublicOrder(old.token))!.useCredits, false);
  });

  test("corridas de créditos: dois pedidos confirmados, duas retiradas e a mesma chave ao mesmo tempo", async () => {
    const { token, ...customer } = await enter("+351916000001");
    const move = (kind: "atribuicao" | "retirada", amountCents: number, key: string = randomUUID()) =>
      db.transaction((tx) => addMovement(tx, { customerId: customer.id, kind, source: "troca", amountCents, paid: null, note: null, key, userId: null }));
    const balance = async () => (await balanceOf(db, customer.id)).totalCents;
    const key = randomUUID();
    const granted = await Promise.all(Array.from({ length: 4 }, () => move("atribuicao", 1000, key)));
    assert.ok(granted.every((r) => r.ok));
    assert.equal(await balance(), 1000);

    const placed = await Promise.all([18, 19].map((i) => send({ seenCustomerId: customer.publicId, date: days[i], useCredits: true }, undefined, token)));
    const ids = (await Promise.all(placed.map(orderRow))).map((o) => o.id);
    await Promise.all(ids.map((id) => changeStatus(db, id, "criado", "confirmado", null)));
    const credits = (await Promise.all(ids.map((id) => getOrder(db, id)))).map((o) => o!.creditCents);
    assert.deepEqual(credits.sort((a, b) => a - b), [0, 1000]);
    assert.equal(await balance(), 0);

    await Promise.all(ids.flatMap((id) => [changeStatus(db, id, "confirmado", "cancelado", null), changeStatus(db, id, "confirmado", "cancelado", null)]));
    assert.equal(await balance(), 1000);
    const withdrawn = await Promise.all([move("retirada", 700), move("retirada", 700)]);
    assert.deepEqual(withdrawn.map((r) => r.ok).sort(), [false, true]);
    assert.equal(await balance(), 300);
  });

  test("mover todos: verificar não grava, um recusado não trava os outros, e anular repõe os créditos", async () => {
    const grant = (customerId: number, amountCents: number) =>
      db.transaction((tx) => addMovement(tx, { customerId, kind: "atribuicao", source: "troca", amountCents, paid: null, note: null, key: randomUUID(), userId: null }));
    const [userId] = (await db.insert(t.users).values({ email: `${randomUUID()}@exemplo.pt`, name: "Equipa", passwordHash: "x" }).returning()).map((u) => u.id);
    const [rich, poor] = [await enter("+351916000011"), await enter("+351916000012")];
    await grant(rich.id, order.seenTotalCents + 500);
    await grant(poor.id, 1000);
    const date = days[23];
    const mine = ({ token, publicId }: typeof rich, on = date) => send({ seenCustomerId: publicId, date: on, useCredits: true }, undefined, token);
    const ids: number[] = [];
    for (const result of [await mine(rich), await mine(poor), await send({ date })]) ids.push((await orderRow(result)).id);
    const [a, b, c] = ids;
    const states = async (list = ids) => Promise.all(list.map(async (id) => { const o = (await getOrder(db, id))!; return [o.status, o.creditCents, o.receivedCents]; }));
    const balances = () => Promise.all([rich, poor].map(async (p) => (await balanceOf(db, p.id)).totalCents));
    const move = (mode: "verificar" | "mover" | "anular", list: number[], from: "criado" | "confirmado", to: "criado" | "confirmado") => moveOrders(db, { ids: list, from, to, userId, mode });
    const before = [await states(), await balances(), await db.$count(t.orderStatusHistory)];

    const preview = await move("verificar", ids, "criado", "confirmado");
    assert.deepEqual([await states(), await balances(), await db.$count(t.orderStatusHistory)], before);
    assert.deepEqual(preview.moved, [a, c]);
    assert.deepEqual(preview.credits, { orders: 1, cents: order.seenTotalCents });
    assert.deepEqual(preview.left.map((o) => [o.id, /saldo/.test(o.reason)]), [[b, true]]);

    assert.deepEqual(await move("mover", ids, "criado", "confirmado"), preview);
    assert.deepEqual(await states(), [["confirmado", order.seenTotalCents, 0], ["criado", 0, 0], ["confirmado", 0, 0]]);
    assert.deepEqual(await balances(), [500, 1000]);

    // Outra pessoa muda um deles: fica como está, e o outro volta a criado com o saldo reposto.
    await changeStatus(db, c, "confirmado", "em_preparacao", userId);
    const undone = await move("anular", [a, c], "confirmado", "criado");
    assert.deepEqual([undone.moved, undone.left.map((o) => o.reason)], [[a], ["Está agora como “Em preparação”."]]);
    assert.deepEqual(await states(), [["criado", 0, 0], ["criado", 0, 0], ["em_preparacao", 0, 0]]);
    assert.deepEqual(await balances(), [order.seenTotalCents + 500, 1000]);

    // Um saldo que só chega para um pedido: passa o mais antigo, também ao verificar.
    const second = (await orderRow(await mine(rich, days[24]))).id;
    assert.deepEqual((await move("verificar", [second, a], "criado", "confirmado")).moved, [a]);

    // Por identificar com créditos, com um desconto por aplicar e num dia acima da capacidade: alguém tem de decidir.
    const anonymous = (await orderRow(await send({ date: days[24], useCredits: true }))).id;
    await db.update(t.orders).set({ useCredits: true }).where(eq(t.orders.id, anonymous));
    const missed = await orderRow(await send({ date: days[24] }));
    await db.update(t.customers).set({ discountPercent: 10 }).where(eq(t.customers.id, missed.customerId!));
    const reasonsNow = async () => (await move("verificar", [anonymous, missed.id], "criado", "confirmado")).left.map((o) => o.reason);
    const [first, last] = await reasonsNow();
    assert.match(first, /não está identificado/);
    assert.match(last, /10% de desconto/);
    await db.insert(t.deliveryExceptions).values({ date: days[24], closed: false, capacity: 2 });
    assert.ok((await reasonsNow()).every((reason) => /Dia cheio/.test(reason)));
    await db.update(t.customers).set({ discountPercent: 0 }).where(eq(t.customers.id, missed.customerId!));
    assert.deepEqual((await moveOrders(db, { ids: [missed.id], from: "criado", to: "entregue", userId, mode: "verificar" })).moved, [missed.id]); // entregue não olha ao dia
    await db.delete(t.deliveryExceptions).where(eq(t.deliveryExceptions.date, days[24]));
    await freeDays();
  });

  test("mudar preços, nomes e arquivar no admin não muda um pedido já feito", async () => {
    const result = await send({ date: days[10], phone: "912000002" });
    assert.ok(result.ok);
    const { id: orderId } = await orderRow(result);
    const before = await getOrder(db, orderId);
    const undo = new Error("desfazer");
    await assert.rejects(db.transaction(async (tx) => {
      await tx.update(t.priceTiers).set({ priceCents: 1 });
      const archive = { name: "Outro nome", extraCents: 999, active: false };
      for (const table of [t.ingredients, t.pokeOptions, t.products]) await tx.update(table).set({ ...archive, archivedAt: new Date() });
      await tx.update(t.weeklyMenuItems).set(archive);
      await tx.update(t.mealSizes).set({ active: false, archivedAt: new Date() });
      await tx.update(t.zones).set({ feeCents: 1, active: false, archivedAt: new Date() });
      assert.equal((await readCatalog(tx)).sizes.length, 0);
      const orders = await tx.select().from(t.orders).where(eq(t.orders.id, orderId));
      assert.equal(orders[0].totalCents, order.seenTotalCents);
      assert.deepEqual(await getOrder(tx, orderId), before);
      throw undo;
    }), undo);
  });

  test("recusa totais falsos, itens desaparecidos e dados inválidos sem gravar nada", async () => {
    const count = await total();
    const fake = await send({ seenTotalCents: 1 });
    assert.equal(!fake.ok && fake.reason, "catalogo");
    const gone = await send({ entries: [{ ref: { kind: "simples", productId: 999999 }, quantity: 1 }] });
    assert.equal(!gone.ok && gone.reason, "catalogo");
    const zone = await send({ zoneId: 999999 });
    assert.equal(!zone.ok && zone.reason, "catalogo");
    const bad: Partial<OrderInput>[] = [{ key: "x" }, { name: " " }, { name: "a".repeat(81) }, { phone: "123" }, { address: "" }, { notes: "a".repeat(501) }, { date: "2026-02-30" }, { entries: [] }, { entries: Array(51).fill(order.entries[0]) }];
    for (const changes of bad) assert.deepEqual(await send(changes), { ok: false, reason: "invalido" });
    assert.deepEqual(await createOrder(null, "x", null), { ok: false, reason: "invalido" });
    assert.equal((await send({ date: "2020-01-01" })).ok, false);
    assert.equal(await total(), count);
  });

  test("corrida: 10 pedidos para um dia com 3 vagas gravam 3; cancelar liberta uma", async () => {
    const date = days[1];
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => send({ date, ...(i === 0 && { key }) })));
    assert.deepEqual(reasons(results), [...Array(7).fill("dia"), ...Array(3).fill("ok")]);

    const saved = results.find((r) => r.ok)!;
    const row = await orderRow(saved);
    assert.deepEqual(await send({ date, key: row.idempotencyKey! }), saved); // dia cheio, mas a chave já está gravada
    assert.equal((await send({ date })).ok, false);
    await db.update(t.orders).set({ status: "cancelado" }).where(eq(t.orders.id, row.id));
    assert.equal((await send({ date })).ok, true);
  });

  test("duplo toque: 5 envios com a mesma chave criam um só pedido", async () => {
    const count = await total();
    const same = { date: days[2], key: randomUUID(), phone: "913000001" };
    const results = await Promise.all(Array.from({ length: 5 }, () => send(same)));
    assert.ok(results[0].ok);
    for (const result of results) assert.deepEqual(result, results[0]);
    assert.equal(await total(), count + 1);
  });

  test("limites por telemóvel e IP; o mesmo número é um só cliente e as notas da equipa ficam", async () => {
    const results: OrderResult[] = [];
    for (let i = 0; i < 6; i++) {
      results.push(await send({ date: days[3 + i], phone: i % 2 ? "00351 914-000-000" : "914000000", name: `Nome ${i}` }));
      if (i === 0) await db.update(t.customers).set({ notes: "interna" }).where(eq(t.customers.phone, "+351914000000"));
    }
    assert.deepEqual(reasons(results), ["limite", "ok", "ok", "ok", "ok", "ok"]);
    const customers = await db.select().from(t.customers).where(eq(t.customers.phone, "+351914000000"));
    assert.deepEqual(customers.map((c) => [c.name, c.notes]), [["Nome 0", "interna"]]);

    await db.insert(t.orderAttempts).values(Array.from({ length: 30 }, () => ({ ip: "cheio" })));
    assert.deepEqual(reasons([await send({}, "cheio")]), ["limite"]);
  });

  test("código: certo, errado, expirado, já usado, esgotado e de outro pedido", async () => {
    const wrong = (code: string) => String((Number(code) + 1) % 1e6).padStart(6, "0");
    const [a, b] = [await reserve("+351917000001"), await reserve("+351917000002")];
    assert.deepEqual(await redeem(a.challenge, wrong(a.code)), { ok: false, reason: "errado" });
    if (a.code !== b.code) assert.deepEqual(await redeem(b.challenge, a.code), { ok: false, reason: "errado" });
    assert.equal((await redeem(a.challenge, a.code)).ok, true);
    assert.deepEqual(await redeem(a.challenge, a.code), { ok: false, reason: "expirado" });

    // O mesmo código ao mesmo tempo em dois separadores só abre uma sessão.
    const twice = await Promise.all([redeem(b.challenge, b.code), redeem(b.challenge, b.code)]);
    assert.deepEqual(twice.map((r) => r.ok).sort(), [false, true]);

    const tired = await reserve("+351917000003");
    const tries = await Promise.all(Array.from({ length: 8 }, () => redeem(tired.challenge, wrong(tired.code))));
    assert.deepEqual(tries.map((r) => !r.ok && r.reason).sort(), [...Array(5).fill("errado"), ...Array(3).fill("expirado")]);
    assert.deepEqual(await redeem(tired.challenge, tired.code), { ok: false, reason: "expirado" });

    const late = await reserve("+351917000004");
    await db.update(t.loginCodes).set({ createdAt: new Date(Date.now() - 10 * 6e4 - 1000) }).where(eq(t.loginCodes.id, late.id));
    assert.deepEqual(await redeem(late.challenge, late.code), { ok: false, reason: "expirado" });
    assert.deepEqual(await redeem("inventado", "123456"), { ok: false, reason: "expirado" });
  });

  test("limites dos códigos, também em simultâneo; os recusados não gastam o teto", async () => {
    await db.delete(t.loginCodes);
    const race = async (ask: (i: number) => Promise<unknown>) => (await Promise.all(Array.from({ length: 10 }, (_, i) => ask(i)))).filter(Boolean).length;
    assert.equal(await race(() => reserve("+351918000001")), 3); // por número e hora
    await db.update(t.loginCodes).set({ createdAt: new Date(Date.now() - 2 * 36e5) });
    assert.equal(await race(() => reserve("+351918000001")), 3);
    await db.update(t.loginCodes).set({ createdAt: new Date(Date.now() - 2 * 36e5) });
    assert.equal(await reserve("+351918000001"), null); // seis no dia

    await db.insert(t.loginCodes).values(Array.from({ length: 15 }, (_, i) => ({ phone: `+3519181000${10 + i}`, ip: "cheio", challengeHash: `x${i}`, codeHash: "x" })));
    assert.equal(await race((i) => reserve(`+35191820000${i}`, "cheio")), 5); // por IP e hora

    const count = await db.$count(t.loginCodes);
    assert.equal(await race((i) => login.reserveCode(db, `+35191830000${i}`, `outro-${i}`, count + 4)), 4); // em toda a loja
    assert.equal(await db.$count(t.loginCodes), count + 4);

    await db.update(t.loginCodes).set({ createdAt: new Date(Date.now() - 25 * 36e5) });
    const kept = await reserve("+351918000001"); // ao fim de um dia apagam-se
    assert.equal(await db.$count(t.loginCodes), 1);
    await login.failCode(db, kept.id, "190");
    assert.deepEqual(await login.codeSummary(db), { asked: 1, failed: 1, lastError: "190" });
  });

  test("um número novo e um de cliente respondem igual, e nada fica em claro na base de dados", async () => {
    await db.insert(t.customers).values({ phone: "+351917000010", name: "Rica", notes: "Segredo da equipa" });
    const secrets: string[] = [];
    const results = [];
    for (const phone of ["+351917000010", "+351917000011"]) {
      const { challenge, code } = await reserve(phone);
      const result = await redeem(challenge, code);
      assert.ok(result.ok);
      secrets.push(challenge, code, result.token);
      results.push(result);
      assert.deepEqual(Object.keys((await login.customerBySession(db, result.token))!), ["id", "publicId", "name", "phone", "companyName", "discountPercent"]); // sem notas
    }
    assert.deepEqual(...results.map((r) => Object.keys(r)) as [string[], string[]]);
    const hashes = [...await db.select({ a: t.loginCodes.challengeHash, b: t.loginCodes.codeHash }).from(t.loginCodes), ...await db.select({ a: t.customerSessions.tokenHash }).from(t.customerSessions)].flatMap((r) => Object.values(r));
    assert.ok(hashes.includes(createHash("sha256").update(secrets[2]).digest("hex")));
    for (const secret of secrets) assert.ok(!hashes.includes(secret));
    assert.ok(hashes.every((h) => /^[0-9a-f]{64}$/.test(h)));
  });

  test("com sessão valem o cliente e o número dela; sem sessão a ficha não muda e o pedido fica por confirmar", async () => {
    const { token, id, publicId } = await enter("+351917000020");
    const mine = { seenCustomerId: publicId, useCredits: true };
    const own = await orderRow(await send({ ...mine, date: days[20], phone: "917999999", name: "Maria Dona", address: "Rua da Dona" }, undefined, token));
    assert.deepEqual([own.customerId, own.customerPhone, own.phoneVerified, own.useCredits], [id, "+351917000020", true, true]);
    assert.deepEqual((await listAddresses(db, id)).map((a) => [a.address, a.zoneId, a.isDefault]), [["Rua da Dona", order.zoneId, true]]);

    const results: OrderResult[] = [];
    for (let i = 0; i < 4; i++) results.push(await send({ phone: "917000020", date: days[21 + i], name: "Estranho", address: "Outra", useCredits: true }));
    const stranger = await orderRow(results[0]);
    assert.deepEqual([stranger.customerId, stranger.phoneVerified, stranger.useCredits, stranger.address], [id, false, false, "Outra"]);
    assert.deepEqual([(await row(id)).name, (await listAddresses(db, id)).map((a) => a.address)], ["Maria Dona", ["Rua da Dona"]]);
    // O limite de quem não confirmou não bloqueia o dono do número.
    assert.deepEqual(reasons([await send({ phone: "917000020", date: days[25] })]), ["limite"]);
    assert.equal((await send({ ...mine, date: days[25] }, undefined, token)).ok, true);
  });

  test("se a sessão não é a que a página mostrava, recusa sem gravar; a mesma chave devolve o pedido feito", async () => {
    const { token, id, publicId } = await enter("+351917000030");
    const key = randomUUID();
    const placed = await send({ seenCustomerId: publicId, date: days[26], key }, undefined, token);
    assert.ok(placed.ok);
    const count = await total();
    for (const [seenCustomerId, cookie] of [[null, token], [randomUUID(), token], [String(id), token], [publicId, null], [publicId, "inventado"]] as const)
      assert.deepEqual(await send({ seenCustomerId, date: days[26] }, undefined, cookie), { ok: false, reason: "cliente" });
    assert.equal(await total(), count);
    assert.deepEqual(await send({ seenCustomerId: null, date: days[26], key }), placed);
    assert.ok(await login.renewSession(db, token));
    await db.update(t.customerSessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(t.customerSessions.customerId, id));
    assert.deepEqual([await login.customerBySession(db, token), await login.renewSession(db, token)], [null, null]);
  });

  test("sessões: terminar, mudar o número, juntar e apagar; entrar não muda a versão da ficha", async () => {
    const session = (token: string) => login.customerBySession(db, token);
    const a = await enter("+351917000040");
    const before = await row(a.id);
    const again = await enter("+351917000040");
    const after = await row(a.id);
    assert.deepEqual(after.updatedAt, before.updatedAt);
    assert.ok(after.lastLoginAt! > before.lastLoginAt!);
    const view = await getCustomer(db, a.id, today, 45);
    assert.equal(view && "sessions" in view && view.sessions, 2);
    await login.endSession(db, again.token);
    assert.deepEqual([await session(again.token), (await session(a.token))?.id], [null, a.id]);

    const edit = { name: "Ana", companyName: null, discountPercent: 0, notes: null };
    const version = async () => (await row(a.id)).updatedAt.toISOString();
    await db.transaction(async (tx) => updateCustomer(tx, a.id, await version(), { ...edit, phone: "+351917000040" }));
    assert.ok(await session(a.token)); // só o nome mudou
    await db.transaction(async (tx) => updateCustomer(tx, a.id, await version(), { ...edit, phone: "+351917000041" }));
    assert.equal(await session(a.token), null);

    const kept = await enter("+351917000041");
    const gone = await enter("+351917000042");
    const recent = (await row(gone.id)).lastLoginAt;
    await db.transaction((tx) => mergeCustomers(tx, kept.id, gone.id));
    assert.deepEqual([(await session(gone.token))?.id, (await session(gone.token))?.phone], [kept.id, "+351917000042"]);
    assert.deepEqual([(await row(kept.id)).lastLoginAt, (await row(gone.id)).lastLoginAt], [recent, null]);
    assert.equal((await enter("+351917000042")).id, kept.id); // o número antigo entra no registo que ficou

    const placed = await send({ seenCustomerId: kept.publicId, date: days[27] }, undefined, gone.token);
    const { id: placedId, customerPhone } = await orderRow(placed);
    assert.equal(customerPhone, "+351917000042");
    await db.update(t.orders).set({ status: "cancelado" }).where(eq(t.orders.customerId, kept.id));
    assert.deepEqual(await db.transaction((tx) => eraseCustomer(tx, kept.id)), { ok: true });
    assert.deepEqual([await session(kept.token), await session(gone.token)], [null, null]);
    assert.equal(await db.$count(t.loginCodes, sql`${t.loginCodes.phone} in ('+351917000041', '+351917000042')`), 0);
    const [erased] = await db.select().from(t.orders).where(eq(t.orders.id, placedId)); // o link público mudou
    assert.equal(erased.phoneVerified, null);
  });

  test("mudar o telemóvel de um pedido no admin retira a confirmação; o resto não", async () => {
    const { token, publicId } = await enter("+351917000050");
    await setNotices(true);
    const placed = await send({ seenCustomerId: publicId, date: days[28], notices: true }, undefined, token);
    await setNotices(false);
    assert.ok(placed.ok);
    const { id: orderId } = await orderRow(placed);
    for (const [phone, expected] of [["917000050", true], ["917000051", null]] as const) {
      const view: OrderView = (await getOrder(db, orderId))!;
      const draft = parseDraft({ ...view, phone, name: "Outro", items: view.lines.map(({ id, quantity }) => ({ id, quantity })), fee: euroInput(view.amounts.feeCents), discount: "" });
      assert.deepEqual(await db.transaction((tx) => updateOrder(tx, view.id, view.version, draft)), { ok: true });
      assert.equal((await getOrder(db, orderId))!.phoneVerified, expected);
      assert.equal((await orderRow(placed)).noticesConsent, !!expected); // quem aceitou os avisos foi o outro número
    }
  });

  test("avisos: a autorização só fica com a frase mostrada e um aviso ligado, e sem sessão nada diz que o número parou", async () => {
    const consent = async (changes: Partial<OrderInput>, token: string | null = null) => (await orderRow(await send({ date: days[35], ...changes }, undefined, token))).noticesConsent;
    assert.equal(await consent({ notices: true }), false); // tudo desligado
    await setNotices(true);
    assert.deepEqual([await consent({ notices: true }), await consent({ notices: false })], [true, false]);
    const { token, id, publicId } = await enter("+351917000060");
    await db.transaction((tx) => setStopped(tx, id, true));
    assert.equal(await consent({ notices: true, seenCustomerId: publicId, date: days[36] }, token), false);
    assert.equal(await consent({ notices: true, phone: "917000060", date: days[36] }), true); // trava-se só ao enviar
    await setNotices(false);
  });

  /* ---------- Código de cliente ---------- */

  const setCode = (id: number, had: boolean, create = true) => db.transaction((tx) => login.setCustomerCode(tx, id, had, create));
  const enterCode = (code: string, ip = `ip-${ips++}`, now?: Date) => db.transaction((tx) => login.redeemCustomerCode(tx, code, ip, now));
  const newCustomer = (phone: string, name: string | null = null) => db.transaction((tx) => createCustomer(tx, { phone, name, companyName: null, discountPercent: 0, address: "", zoneId: null, notes: null }));
  const wrongCode = "AAAA-AAAA-AAAA-AAAA-AAAA-AAAA";

  test("código de cliente: serve sempre e de várias formas, até ser trocado ou anulado, e só o hash fica gravado", async () => {
    const { id, created } = await newCustomer("+351919000001", "Rita");
    assert.equal(created, true);
    assert.deepEqual(await newCustomer("+351919000001", "Outra"), { id, created: false });
    assert.equal((await row(id)).name, "Rita");

    const { code } = (await setCode(id, false))!;
    assert.match(code, /^([A-HJKMNP-Z2-9]{4}-){5}[A-HJKMNP-Z2-9]{4}$/);
    const plain = code.replaceAll("-", "");
    assert.doesNotMatch(JSON.stringify(await row(id)), new RegExp(`${code}|${plain}`, "i"));
    const tokens: string[] = [];
    for (const typed of [code, plain, ` ${code.toLowerCase()} `, code.replaceAll("-", " "), `https://buefit.com/login#${code}`, `Olá Rita! O teu link:\nhttp://localhost:3000/login#${code}\nGuarda-o.`]) {
      const result = await enterCode(typed);
      assert.ok(result.ok, typed);
      tokens.push(result.token);
    }
    const me = (await login.customerBySession(db, tokens[0]))!;
    assert.deepEqual([me.id, me.phone], [id, "+351919000001"]);

    // Um pedido com esta sessão é de um cliente identificado, e pode usar créditos.
    const placed = await send({ seenCustomerId: me.publicId, date: days[29], useCredits: true }, undefined, tokens[0]);
    const saved = await orderRow(placed);
    assert.deepEqual([saved.customerId, saved.phoneVerified, saved.useCredits], [id, true, true]);

    assert.equal(await setCode(id, false), null); // o ecrã não sabia que já havia um
    const second = (await setCode(id, true))!;
    assert.equal(await login.customerBySession(db, tokens[0]), null);
    assert.deepEqual(await enterCode(code), { ok: false, reason: "errado", waitSeconds: 0 });
    const again = await enterCode(second.code);
    assert.ok(again.ok);
    assert.ok(await setCode(id, true, false));
    assert.equal(await login.customerBySession(db, again.token), null);
    // Substituído, anulado, inventado e mal escrito respondem todos igual.
    for (const typed of [code, second.code, wrongCode, "x"]) assert.deepEqual(await enterCode(typed), { ok: false, reason: "errado", waitSeconds: 0 });
  });

  test("bloqueio: 1, 5, 15, 30 e 60 minutos e a duplicar até 24 horas; não se prolonga e volta a zero", async () => {
    const { id } = await newCustomer("+351919000002");
    const { code } = (await setCode(id, false))!;
    let now = Date.parse("2030-01-01T10:00:00Z");
    const at = (typed: string, ip = "bloqueado") => enterCode(typed, ip, new Date(now));
    const wrong = (waitSeconds: number) => ({ ok: false, reason: "errado", waitSeconds });
    const blocked = (waitSeconds: number) => ({ ok: false, reason: "bloqueado", waitSeconds });
    assert.deepEqual([await at(wrongCode), await at(wrongCode), await at(wrongCode)], [wrong(0), wrong(0), wrong(60)]);
    for (const minutes of [5, 15, 30, 60, 120, 240, 480, 960, 1440, 1440]) {
      const [current] = await db.select().from(t.codeFailures).where(eq(t.codeFailures.ip, "bloqueado"));
      now = current.blockedUntil.getTime() - 10_000;
      assert.deepEqual([await at(code), await at(wrongCode)], [blocked(10), blocked(10)]); // nem o certo, e não conta
      now += 10_000;
      assert.deepEqual(await at(wrongCode), wrong(minutes * 60));
    }
    assert.equal((await at(code, "outro-ip")).ok, true); // só bloqueia quem errou
    now += 1440 * 6e4 + 864e5 - 1000; // um segundo antes de fazerem 24 horas sem bloqueio
    assert.deepEqual(await at(wrongCode), wrong(1440 * 60));
    now += 1440 * 6e4 + 864e5 + 1000;
    assert.deepEqual([await at(wrongCode), await at(wrongCode)], [wrong(0), wrong(0)]);
    assert.equal((await at(code)).ok, true); // um certo também volta a zero
    assert.deepEqual([await at(wrongCode), await at(wrongCode), await at(wrongCode)], [wrong(0), wrong(0), wrong(60)]);

    // Bloqueado, continua a encomendar e a entrar com o código por WhatsApp.
    assert.equal((await send({ date: days[30] }, "bloqueado")).ok, true);
    assert.ok(await reserve("+351919000002", "bloqueado"));
  });

  test("tentativas em simultâneo não escapam à contagem", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => enterCode(wrongCode, "corrida")));
    assert.deepEqual(results.map((r) => !r.ok && r.reason).sort(), [...Array(9).fill("bloqueado"), ...Array(3).fill("errado")]);
    const [saved] = await db.select().from(t.codeFailures).where(eq(t.codeFailures.ip, "corrida"));
    assert.equal(saved.failures, 3);
  });

  test("juntar, mudar o número e apagar tratam do código de cliente", async () => {
    const make = async (phone: string, withCode = true) => {
      const { id } = await newCustomer(phone);
      return { id, code: withCode ? (await setCode(id, false))!.code : "" };
    };
    const owner = async (code: string) => { const r = await enterCode(code); return r.ok ? (await pickIds(r.token)).id : null; };
    const merge = (keep: number, remove: number) => db.transaction((tx) => mergeCustomers(tx, keep, remove));
    const [a, b, c] = [await make("+351919000011"), await make("+351919000012"), await make("+351919000013", false)];
    await merge(a.id, b.id); // os dois têm: fica o do registo que fica
    assert.deepEqual([await owner(a.code), await owner(b.code)], [a.id, null]);
    await merge(c.id, a.id); // o que fica não tem: recebe o do outro
    assert.equal(await owner(a.code), c.id);
    assert.equal((await row(a.id)).accessCodeHash, null);

    const edit = { name: "Cê", companyName: null, discountPercent: 0, notes: null };
    const save = async (phone: string) => db.transaction(async (tx) => updateCustomer(tx, c.id, (await row(c.id)).updatedAt.toISOString(), { ...edit, phone }));
    await save("+351919000013");
    assert.equal(await owner(a.code), c.id); // só o nome mudou
    await save("+351919000014");
    assert.equal(await owner(a.code), null);

    const { code } = (await setCode(c.id, false))!;
    assert.deepEqual(await db.transaction((tx) => eraseCustomer(tx, c.id)), { ok: true });
    assert.equal(await owner(code), null);
  });

  test("os dois modos: livre aceita sempre; a confirmar, só com sessão ou escolhendo continuar sem confirmar", async () => {
    const mode = async (value: "livre" | "confirmar") => {
      const { login: saved } = await readSettings(db);
      await db.insert(t.settings).values({ key: "login", value: { ...saved, mode: value } }).onConflictDoUpdate({ target: t.settings.key, set: { value: { ...saved, mode: value } } });
    };
    assert.equal((await readSettings(db)).login.mode, "livre");
    assert.equal((await orderRow(await send({ date: days[31] }))).phoneVerified, false);
    try {
      await mode("confirmar"); // com a loja aberta: a página ainda mostrava o modo livre
      const count = await total();
      assert.deepEqual(await send({ date: days[31] }), { ok: false, reason: "confirmar" });
      assert.equal(await total(), count);
      assert.equal((await orderRow(await send({ date: days[31], unconfirmed: true }))).phoneVerified, false);
      const { token, publicId } = await enter("+351919000020");
      assert.equal((await orderRow(await send({ date: days[31], seenCustomerId: publicId }, undefined, token))).phoneVerified, true);
    } finally {
      await mode("livre");
    }
    assert.equal((await send({ date: days[32] })).ok, true);
  });

  test("referência: única, repete o sorteio se calhar igual, e a pesquisa encontra-a e ao número antigo", async () => {
    const saved = await orderRow(await send({ date: days[33], name: "Zulmira Referência" }));
    assert.match(saved.reference, /^[A-HJKMNP-Z2-9]{6}$/);
    const draws = [saved.reference, saved.reference, "ZZZZZ2"];
    assert.equal(await freeReference(db, () => draws.shift()!), "ZZZZZ2");
    await assert.rejects(db.update(t.orders).set({ reference: saved.reference }).where(eq(t.orders.id, saved.id - 1)), (e: { cause?: { code?: string } }) => e.cause?.code === "23505");

    const find = async (q: string) => (await listOrders(db, parseFilters({ q }), today)).orders.map((o) => o.id);
    const old = String(saved.id).padStart(4, "0");
    for (const q of [`#${saved.reference}`, saved.reference, saved.reference.toLowerCase(), `#${saved.reference.toLowerCase()}`, `#${old}`]) assert.deepEqual(await find(q), [saved.id], q);
    for (const q of [old, "zulmira referencia"]) assert.ok((await find(q)).includes(saved.id), q);
    assert.deepEqual(await find("#zulmira"), []);
    await db.update(t.orders).set({ reference: "SANDRA" }).where(eq(t.orders.id, saved.id));
    const named = await orderRow(await send({ date: days[33], name: "Sandra Nome" }));
    assert.deepEqual((await find("sandra")).sort(), [saved.id, named.id].sort()); // tanto pode ser referência como nome
  });

  test("nada do que a loja responde traz ids do pedido, dos itens ou do cliente", async () => {
    const result = await send({ date: days[34] });
    assert.deepEqual(Object.keys(result).sort(), ["ok", "token"]);
    const shown = (await getPublicOrder(result.ok ? result.token : ""))!;
    const keys = new Set<string>();
    JSON.stringify(shown, (key, value) => { keys.add(key); return value; });
    assert.deepEqual([...keys].filter((k) => /id$/i.test(k)), []);
    assert.equal(shown.reference, (await orderRow(result)).reference);
  });

  test("desconto: só para o cliente da sessão, com qualquer das identificações, e o total é sempre o do servidor", async () => {
    await freeDays();
    const totalFor = async (percent: number) => {
      const shop = shopData(await readCatalog(db), await readActiveMenu(db, new Date()), (await readSettings(db)).poke, percent);
      return resolveCart(order.entries, shop).totals.totalCents + (await readZones(db)).find((z) => z.id === order.zoneId)!.feeCents;
    };
    const discount = (id: number, discountPercent: number) => db.update(t.customers).set({ discountPercent, companyName: "Empresa Secreta" }).where(eq(t.customers.id, id));
    const [cheap, half] = [await totalFor(10), await totalFor(50)];
    assert.ok(half < cheap && cheap < order.seenTotalCents);

    const a = await enter("+351919500001");
    const { id: bId } = await newCustomer("+351919500002");
    const byCode = await enterCode((await setCode(bId, false))!.code); // código de cliente
    assert.ok(byCode.ok);
    const b = await pickIds(byCode.token);
    await discount(a.id, 10);
    await discount(b.id, 50);
    const mine = (who: typeof a, seenTotalCents: number, date: string) => send({ seenCustomerId: who.publicId, seenTotalCents, date }, undefined, who.token);

    // O preço normal de quem tem desconto e o preço com desconto de quem não entrou são recusados.
    const count = await total();
    const refused = [await mine(a, order.seenTotalCents, days[31]), await send({ phone: "919500001", seenTotalCents: cheap, date: days[31] }), await send({ phone: "919500099", seenTotalCents: cheap, date: days[31] })];
    assert.deepEqual(refused.map((r) => !r.ok && r.reason === "catalogo" && r.shop.discountPercent), [10, 0, 0]);
    assert.deepEqual(refused[1], refused[2]); // nada diz que aquele número tem desconto
    assert.equal(await total(), count);

    // Ao mesmo tempo, cada um com o seu.
    const placed = await Promise.all([mine(a, cheap, days[31]), mine(b, half, days[31]), mine(a, cheap, days[32]), mine(b, half, days[32])]);
    assert.deepEqual((await Promise.all(placed.map(orderRow))).map((o) => [o.customerId, o.phoneVerified, o.customerDiscountPercent, o.totalCents]),
      [[a.id, true, 10, cheap], [b.id, true, 50, half], [a.id, true, 10, cheap], [b.id, true, 50, half]]);
    const saved = await orderRow(placed[0]);
    const items = await db.select().from(t.orderItems).where(eq(t.orderItems.orderId, saved.id));
    assert.equal(items.reduce((sum, i) => sum + i.customerDiscountCents * i.quantity, 0), saved.customerDiscountCents);
    assert.ok(saved.discountCents > saved.customerDiscountCents && saved.customerDiscountCents > 0);
    const shown = (await getPublicOrder(placed[0].ok ? placed[0].token : ""))!;
    assert.deepEqual([shown.customerDiscountCents, shown.totalCents], [saved.customerDiscountCents, cheap]);
    assert.doesNotMatch(JSON.stringify(shown), /Secreta/);

    // Por confirmar: preço normal, e a resposta não se distingue da de um número sem desconto.
    const results = [await send({ phone: "919500001", date: days[33] }), await send({ phone: "919500098", date: days[33] })];
    assert.deepEqual(results.map((r) => Object.keys(r)), [["ok", "token"], ["ok", "token"]]);
    const plain = await orderRow(results[0]);
    assert.deepEqual([plain.customerId, plain.phoneVerified, plain.customerDiscountPercent, plain.customerDiscountCents, plain.totalCents], [a.id, false, 0, 0, order.seenTotalCents]);
    assert.equal((await getOrder(db, plain.id))!.discountPercent, 10); // a equipa é que o vê

    // A percentagem muda com a página aberta: recusa com a loja certa, e o pedido feito fica como estava.
    await discount(a.id, 50);
    const stale = await mine(a, cheap, days[34]);
    assert.equal(!stale.ok && stale.reason === "catalogo" && stale.shop.discountPercent, 50);
    assert.equal((await orderRow(placed[0])).totalCents, cheap);
  });

  test("a migração preenche os pedidos que já existiam", async () => {
    const undo = new Error("desfazer");
    const file = readdirSync("drizzle").find((name) => name.startsWith("0011_"))!;
    const steps = readFileSync(`drizzle/${file}`, "utf8").split("--> statement-breakpoint").filter((s) => /"orders"/.test(s));
    await assert.rejects(db.transaction(async (tx) => {
      await tx.execute(sql`alter table orders drop column reference`);
      for (const step of steps) await tx.execute(sql.raw(step));
      const { rows: [check] } = await tx.execute(sql`select count(*)::int as all, count(distinct reference)::int as distinct, bool_and(reference ~ '^[A-HJKMNP-Z2-9]{6}$') as valid from orders`);
      assert.ok(Number(check.all) > 10);
      assert.deepEqual([check.distinct, check.valid], [check.all, true]);
      throw undo;
    }), undo);
  });

  /* ---------- Moradas ---------- */

  const edit = (address: string) => ({ address, zoneId: order.zoneId });
  const save = (customerId: number, address: string, id: string | null = null) => db.transaction((tx) => saveAddress(tx, customerId, id, edit(address)));
  const saved = async (customerId: number) => (await listAddresses(db, customerId)).map((a) => [a.address, a.isDefault]);
  const idOf = async (customerId: number, address: string) => (await listAddresses(db, customerId)).find((a) => a.address === address)!.id;

  test("moradas: uma só padrão, sem repetir, com limite, e remover a padrão passa a outra", async () => {
    const { id } = await newCustomer("+351919700001");
    assert.ok((await save(id, "Rua A 1")).ok);
    assert.ok((await save(id, "Rua B 2")).ok);
    assert.ok((await save(id, "Rua C 3")).ok);
    assert.deepEqual(await save(id, " rua  a 1"), { ok: false, reason: "repetida" });
    assert.deepEqual(await saved(id), [["Rua A 1", true], ["Rua B 2", false], ["Rua C 3", false]]);
    await assert.rejects(db.update(t.customerAddresses).set({ isDefault: true }).where(eq(t.customerAddresses.customerId, id)), (e: { cause?: { code?: string } }) => e.cause?.code === "23505");

    const [b, c] = [await idOf(id, "Rua B 2"), await idOf(id, "Rua C 3")];
    await Promise.all([b, c, b, c].map((x) => db.transaction((tx) => setDefaultAddress(tx, id, x))));
    assert.equal((await saved(id)).filter(([, isDefault]) => isDefault).length, 1);
    await db.transaction((tx) => setDefaultAddress(tx, id, c));
    assert.equal(await db.transaction((tx) => removeAddress(tx, id, c)), true);
    assert.deepEqual(await saved(id), [["Rua A 1", true], ["Rua B 2", false]]);
    assert.ok((await save(id, "Rua B 22", b)).ok);

    const more = await Promise.all(Array.from({ length: MAX_ADDRESSES + 2 }, (_, i) => save(id, `Travessa ${i}`)));
    assert.equal(more.filter((r) => !r.ok && r.reason === "limite").length, 4);
    assert.equal((await saved(id)).length, MAX_ADDRESSES);
  });

  test("moradas: ninguém mexe nas de outro cliente", async () => {
    const [mine, other] = [await newCustomer("+351919700011"), await newCustomer("+351919700012")];
    await save(other.id, "Rua do Outro");
    const target = await idOf(other.id, "Rua do Outro");
    assert.deepEqual(await save(mine.id, "Trocada", target), { ok: false, reason: "missing" });
    assert.equal(await db.transaction((tx) => removeAddress(tx, mine.id, target)), false);
    assert.equal(await db.transaction((tx) => setDefaultAddress(tx, mine.id, target)), false);
    assert.deepEqual([await saved(mine.id), await saved(other.id)], [[], [["Rua do Outro", true]]]);
  });

  test("moradas: um pedido com sessão guarda uma nova; sem sessão só a primeira, e os pedidos feitos não mudam", async () => {
    await freeDays();
    const { token, id, publicId } = await enter("+351919700021");
    const place = (address: string, date: string) => send({ seenCustomerId: publicId, address, date }, undefined, token);
    const first = await orderRow(await place("Rua Um", days[1]));
    await place("rua um", days[1]);
    await place("Rua Dois", days[1]);
    assert.deepEqual(await saved(id), [["Rua Um", true], ["Rua Dois", false]]);
    await db.transaction(async (tx) => removeAddress(tx, id, await idOf(id, "Rua Um")));
    assert.equal((await db.select().from(t.orders).where(eq(t.orders.id, first.id)))[0].address, "Rua Um");

    await send({ phone: "919700021", address: "Rua do Estranho", date: days[2] });
    assert.deepEqual(await saved(id), [["Rua Dois", true]]);
    const stranger = await orderRow(await send({ phone: "919700022", address: "Primeira", date: days[2] }));
    assert.deepEqual(await saved(stranger.customerId!), [["Primeira", true]]);
  });

  test("moradas: juntar clientes não repete e apagar tira-as", async () => {
    const [keep, remove] = [await newCustomer("+351919700031"), await newCustomer("+351919700032")];
    for (const address of ["Casa", "Trabalho"]) await save(keep.id, address);
    for (const address of ["Praia", "casa"]) await save(remove.id, address);
    await db.transaction((tx) => mergeCustomers(tx, keep.id, remove.id));
    const [home, ...others] = await saved(keep.id);
    assert.deepEqual([home, others.sort(), await saved(remove.id)], [["Casa", true], [["Praia", false], ["Trabalho", false]], []]); // criadas no mesmo milissegundo, a ordem delas varia
    assert.deepEqual(await db.transaction((tx) => eraseCustomer(tx, keep.id)), { ok: true });
    assert.equal(await db.$count(t.customerAddresses, eq(t.customerAddresses.customerId, keep.id)), 0);
  });

  /* ---------- Pagamento ---------- */

  test("pagamento: o método tem de existir e estar ativo, e só os créditos que chegam o dispensam", async () => {
    await freeDays();
    const methods = (await readPaymentMethods(db)).map(({ id, name }) => ({ id, name }));
    const [method, other] = methods;
    const count = await total();
    const refusal = (balanceCents: number | null, list = methods) => ({ ok: false, reason: "pagamento", methods: list, balanceCents });
    for (const methodId of [null, 999999]) assert.deepEqual(await send({ methodId }), refusal(null));
    assert.deepEqual(await send({ methodId: null, useCredits: true }), refusal(null)); // sem sessão os créditos não contam
    assert.deepEqual(await send({ methodId: "1" as never }), { ok: false, reason: "invalido" });
    await db.update(t.paymentMethods).set({ active: false }).where(eq(t.paymentMethods.id, method.id));
    try {
      assert.deepEqual(await send({ methodId: method.id }), refusal(null, methods.slice(1)));
    } finally {
      await db.update(t.paymentMethods).set({ active: true }).where(eq(t.paymentMethods.id, method.id));
    }

    const { token, id, publicId } = await enter("+351919700041");
    const pay = (methodId: number | null, date: string) => send({ seenCustomerId: publicId, useCredits: true, methodId, date }, undefined, token);
    const grant = (amountCents: number) => db.transaction((tx) => addMovement(tx, { customerId: id, kind: "atribuicao", source: "troca", amountCents, paid: null, note: null, key: randomUUID(), userId: null }));
    await grant(500);
    assert.deepEqual(await pay(null, days[3]), refusal(500));
    assert.equal(await total(), count);
    const both = await pay(other.id, days[3]);
    assert.deepEqual([(await orderRow(both)).paymentMethodId, (await orderRow(both)).useCredits, (await orderRow(both)).paymentStatus, (await orderRow(both)).creditCents], [other.id, true, "por_combinar", 0]);
    assert.equal((await getPublicOrder(both.ok ? both.token : ""))!.methodName, other.name);
    await grant(order.seenTotalCents);
    assert.deepEqual([(await orderRow(await pay(null, days[3]))).paymentMethodId], [null]);
  });

  /* Só a sobremesa do pedido de exemplo, com o total certo. */
  const dessertOnly = async () => {
    const shop = shopData(await readCatalog(db), null, (await readSettings(db)).poke);
    const entries = order.entries.filter((e) => "productId" in e.ref);
    const fee = (await readZones(db)).find((z) => z.id === order.zoneId)!.feeCents;
    return { entries, seenTotalCents: resolveCart(entries, shop).totals.totalCents + fee };
  };

  test("só se entrega nos dias do menu e, sem nenhum, na primeira semana com dias; os itens do menu só nos dele", async () => {
    try {
      await setMenu(today, days[12]);
      const outside = await send({ date: days[13] });
      assert.equal(!outside.ok && outside.reason, "dia");
      assert.deepEqual(!outside.ok && outside.reason === "dia" && outside.shop.menu, { startsOn: today, endsOn: days[12] });
      assert.deepEqual(reasons([await send({ date: days[13], ...await dessertOnly() })]), ["dia"]);
      assert.equal((await send({ date: days[12] })).ok, true); // o último dia conta

      await setMenu(today, today); // sem antecedência possível, já não sobra nenhum dia
      assert.deepEqual(reasons(await Promise.all(days.slice(12, 15).map((date) => send({ date })))), ["dia", "dia", "dia"]);
      const free = (await getDeliveryDays()).filter((d) => d.available).map((d) => d.date);
      assert.equal((await send({ date: free[0], ...await dessertOnly() })).ok, true);
      assert.deepEqual(reasons([await send({ date: addDays(free[0], 7), ...await dessertOnly() })]), ["dia"]);
    } finally {
      await allDays();
    }
  });

  test("sem menu no site recusam-se os itens dele e o resto vende-se", async () => {
    try {
      for (const [from, to] of [[-9, -1], [1, 9]]) { // terminou ontem; abre amanhã
        await setMenu(addDays(today, from), addDays(today, to));
        assert.equal(await readActiveMenu(db, new Date()), null);
        const [free] = (await getDeliveryDays()).filter((d) => d.available);
        const refused = await send({ date: free.date });
        assert.equal(!refused.ok && refused.reason, "catalogo");
        assert.equal((await send({ date: free.date, ...await dessertOnly() })).ok, true);
      }
    } finally {
      await allDays();
    }
  });

  test("na hora marcada, sem ninguém gravar nada, o servidor passa a recusar o menu anterior e a aceitar o seguinte", async () => {
    const [next] = await db.select().from(t.weeklyMenus).where(eq(t.weeklyMenus.status, "rascunho")).limit(1);
    const [dish] = await db.select().from(t.weeklyMenuItems).where(eq(t.weeklyMenuItems.menuId, next.id)).limit(1);
    try {
      await setMenu(addDays(today, -1), days[16]);
      const opens = new Date(Date.now() + 1500);
      await db.update(t.weeklyMenus).set({ startsOn: days[17], endsOn: addDays(days[17], 6), ordersFrom: opens, status: "publicado" }).where(eq(t.weeklyMenus.id, next.id));
      const entries = order.entries.map((e) => (e.ref.kind === "semanal" ? { ...e, ref: { ...e.ref, itemId: dish.id } } : e));
      assert.deepEqual(reasons([await send({ date: days[16] }), await send({ date: days[17], entries })]), ["catalogo", "ok"]);

      await new Promise((done) => setTimeout(done, opens.getTime() - Date.now() + 50));
      const old = await send({ date: days[16] });
      assert.equal(!old.ok && old.reason === "catalogo" && old.shop.menu?.startsOn, days[17]);
      assert.equal((await send({ date: days[17], entries })).ok, true);
      const early = await send({ date: days[16], entries }); // já se encomenda, mas não para antes do primeiro dia
      assert.equal(!early.ok && early.reason, "dia");
    } finally {
      await db.update(t.weeklyMenus).set({ status: "rascunho" }).where(eq(t.weeklyMenus.id, next.id));
      await allDays();
    }
  });

  test("troca de menu, e dois publicados nunca têm dias em comum, nem ao mesmo tempo", async () => {
    const drafts = (await db.select().from(t.weeklyMenus).where(eq(t.weeklyMenus.status, "rascunho"))).slice(0, 2).map((m) => m.id);
    const publish = (id: number, startsOn: string, endsOn: string) => db.update(t.weeklyMenus).set({ startsOn, endsOn, ordersFrom: lisbonInstant(startsOn, "00:00"), status: "publicado" }).where(eq(t.weeklyMenus.id, id));
    try {
      await setMenu("2027-01-02", "2027-01-08");
      await publish(drafts[0], "2027-01-09", "2027-01-17"); // encostado, sem dias em comum
      const active = async (date: string) => (await readActiveMenu(db, lisbonInstant(date, "00:00")))?.id ?? null;
      assert.deepEqual(await Promise.all(["2027-01-01", "2027-01-02", "2027-01-08", "2027-01-09", "2027-01-17", "2027-01-18"].map(active)), [null, menuId, menuId, drafts[0], drafts[0], null]);
      await assert.rejects(publish(drafts[1], "2027-01-17", "2027-01-20"), (e: { cause?: { code?: string } }) => e.cause?.code === "23P01");
      await assert.rejects(publish(drafts[1], "2027-02-02", "2027-02-01"), (e: { cause?: { code?: string } }) => e.cause?.code === "23514");

      await assert.rejects(db.update(t.weeklyMenus).set({ ordersFrom: lisbonInstant("2027-01-18", "00:00") }).where(eq(t.weeklyMenus.id, drafts[0])), (e: { cause?: { code?: string } }) => e.cause?.code === "23514");

      await db.update(t.weeklyMenus).set({ status: "rascunho" }).where(eq(t.weeklyMenus.id, drafts[0]));
      const race = await Promise.allSettled(drafts.map((id) => publish(id, "2027-03-01", "2027-03-07")));
      assert.deepEqual(race.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
    } finally {
      for (const id of drafts) await db.update(t.weeklyMenus).set({ status: "rascunho" }).where(eq(t.weeklyMenus.id, id));
      await allDays();
    }
  });
});
