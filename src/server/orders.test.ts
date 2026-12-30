/* Contra uma base de dados à parte, criada se faltar: a do .env.local com o sufixo _test. Só no Postgres local. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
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
  const { eraseCustomer, getCustomer, mergeCustomers, updateCustomer } = await import("@/db/customers");
  const { addMovement, balanceOf } = await import("@/db/credits");
  const { changeStatus, getOrder, parseDraft, updateOrder } = await import("@/db/orders");
  const { createOrder, getPublicOrder } = await import("./orders");
  const { readActiveMenu, readCatalog } = await import("./catalog");
  const { getDeliveryDays } = await import("./delivery");
  const { readSettings, readZones } = await import("./settings");

  let order: Omit<OrderInput, "key" | "phone" | "date">;
  let days: string[];
  let phones = 910000000;
  let ips = 0;
  const send = (changes: Partial<OrderInput> = {}, ip = `ip-${ips++}`, token: string | null = null) =>
    createOrder({ ...order, date: days[0], key: randomUUID(), phone: String(phones++), ...changes }, ip, token);
  const redeem = (challenge: string, code: string) => db.transaction((tx) => login.useCode(tx, challenge, code));
  const reserve = async (phone: string, ip = `ip-${ips++}`) => (await login.reserveCode(db, phone, ip, 1000))!;
  /* Entra como na loja e devolve a sessão e o cliente. */
  const enter = async (phone: string) => {
    const { challenge, code } = await reserve(phone);
    const result = await redeem(challenge, code);
    assert.ok(result.ok);
    return { token: result.token, id: (await login.customerBySession(db, result.token))!.id };
  };
  const row = async (id: number) => (await db.select().from(t.customers).where(eq(t.customers.id, id)))[0];
  const orderRow = async (result: OrderResult) => (await db.select().from(t.orders).where(eq(t.orders.id, result.ok ? result.id : 0)))[0];
  const today = lisbonNow().date;
  let menuId: number;
  const setMenu = (startsOn: string, endsOn: string) => db.update(t.weeklyMenus).set({ startsOn, endsOn, ordersFrom: lisbonInstant(startsOn, "00:00") }).where(eq(t.weeklyMenus.id, menuId));
  const allDays = () => setMenu(addDays(today, -1), addDays(today, 60));
  const reasons = (results: OrderResult[]) => results.map((r) => (r.ok ? "ok" : r.reason)).sort();
  const total = async () => db.$count(t.orders);

  before(async () => {
    for (const script of ["migrate", "seed"]) execFileSync(process.execPath, [`scripts/${script}.ts`], { env: process.env });
    await db.execute(sql`truncate orders, customers, order_attempts, customer_sessions, login_codes restart identity cascade`);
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
      entries, name: "Maria Teste Apelido", address: "Rua Secreta 12", notes: "Campainha avariada", zoneId: zone.id, useCredits: false, seenCustomerId: null,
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
    const history = await db.select().from(t.orderStatusHistory).where(eq(t.orderStatusHistory.orderId, result.id));
    assert.deepEqual(history.map((h) => [h.fromStatus, h.toStatus]), [[null, "criado"]]);
    assert.equal(await getPublicOrder("x"), null);
  });

  test("o admin lê e edita um pedido da loja, e a página pública separa o desconto manual do de pacotes", async () => {
    const result = await send({ date: days[9], phone: "912000001" });
    assert.ok(result.ok);
    const read = async () => (await getOrder(db, result.id))!;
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
    assert.deepEqual(results.map((r) => Object.keys(r).sort()), [["id", "ok", "token"], ["id", "ok", "token"]]);
    const [first, second] = await Promise.all(results.map((r) => getPublicOrder(r.ok ? r.token : "")));
    const same = (o: typeof first) => ({ ...o, id: 0, items: o!.items.map(({ name, quantity }) => [name, quantity]) });
    assert.deepEqual(same(first), same(second));
    assert.deepEqual([first!.useCredits, first!.creditCents], [false, 0]); // sem sessão não se usam
    assert.doesNotMatch(JSON.stringify(first), /123456|Segredo|balance/i);

    // Uma página aberta antes desta versão não envia os campos novos.
    const old = await createOrder({ ...order, useCredits: undefined, seenCustomerId: undefined, date: days[17], key: randomUUID(), phone: "915000003" }, "ip-antigo", null);
    assert.ok(old.ok);
    assert.equal((await getPublicOrder(old.token))!.useCredits, false);
  });

  test("corridas de créditos: dois pedidos aprovados, duas retiradas e a mesma chave ao mesmo tempo", async () => {
    const { token, ...customer } = await enter("+351916000001");
    const move = (kind: "atribuicao" | "retirada", amountCents: number, key: string = randomUUID()) =>
      db.transaction((tx) => addMovement(tx, { customerId: customer.id, kind, source: "troca", amountCents, paid: null, note: null, key, userId: null }));
    const balance = async () => (await balanceOf(db, customer.id)).totalCents;
    const key = randomUUID();
    const granted = await Promise.all(Array.from({ length: 4 }, () => move("atribuicao", 1000, key)));
    assert.ok(granted.every((r) => r.ok));
    assert.equal(await balance(), 1000);

    const placed = await Promise.all([18, 19].map((i) => send({ seenCustomerId: customer.id, date: days[i], useCredits: true }, undefined, token)));
    const ids = placed.map((r) => (r.ok ? r.id : 0));
    await Promise.all(ids.map((id) => changeStatus(db, id, "criado", "aprovado", null)));
    const credits = (await Promise.all(ids.map((id) => getOrder(db, id)))).map((o) => o!.creditCents);
    assert.deepEqual(credits.sort((a, b) => a - b), [0, 1000]);
    assert.equal(await balance(), 0);

    await Promise.all(ids.flatMap((id) => [changeStatus(db, id, "aprovado", "arquivado", null), changeStatus(db, id, "aprovado", "arquivado", null)]));
    assert.equal(await balance(), 1000);
    const withdrawn = await Promise.all([move("retirada", 700), move("retirada", 700)]);
    assert.deepEqual(withdrawn.map((r) => r.ok).sort(), [false, true]);
    assert.equal(await balance(), 300);
  });

  test("mudar preços, nomes e arquivar no admin não muda um pedido já feito", async () => {
    const result = await send({ date: days[10], phone: "912000002" });
    assert.ok(result.ok);
    const before = await getOrder(db, result.id);
    const undo = new Error("desfazer");
    await assert.rejects(db.transaction(async (tx) => {
      await tx.update(t.priceTiers).set({ priceCents: 1 });
      const archive = { name: "Outro nome", extraCents: 999, active: false };
      for (const table of [t.ingredients, t.pokeOptions, t.products]) await tx.update(table).set({ ...archive, archivedAt: new Date() });
      await tx.update(t.weeklyMenuItems).set(archive);
      await tx.update(t.mealSizes).set({ active: false, archivedAt: new Date() });
      await tx.update(t.zones).set({ feeCents: 1, active: false, archivedAt: new Date() });
      assert.equal((await readCatalog(tx)).sizes.length, 0);
      const orders = await tx.select().from(t.orders).where(eq(t.orders.id, result.id));
      assert.equal(orders[0].totalCents, order.seenTotalCents);
      assert.deepEqual(await getOrder(tx, result.id), before);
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

  test("corrida: 10 pedidos para um dia com 3 vagas gravam 3; arquivar liberta uma", async () => {
    const date = days[1];
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => send({ date, ...(i === 0 && { key }) })));
    assert.deepEqual(reasons(results), [...Array(7).fill("dia"), ...Array(3).fill("ok")]);

    const saved = results.find((r) => r.ok)!;
    const [row] = await db.select().from(t.orders).where(eq(t.orders.id, saved.ok ? saved.id : 0));
    assert.deepEqual(await send({ date, key: row.idempotencyKey! }), saved); // dia cheio, mas a chave já está gravada
    assert.equal((await send({ date })).ok, false);
    await db.update(t.orders).set({ status: "arquivado" }).where(eq(t.orders.id, row.id));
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
      assert.deepEqual(Object.keys((await login.customerBySession(db, result.token))!), ["id", "name", "phone", "address", "zoneId"]); // sem notas
    }
    assert.deepEqual(...results.map((r) => Object.keys(r)) as [string[], string[]]);
    const hashes = [...await db.select({ a: t.loginCodes.challengeHash, b: t.loginCodes.codeHash }).from(t.loginCodes), ...await db.select({ a: t.customerSessions.tokenHash }).from(t.customerSessions)].flatMap((r) => Object.values(r));
    assert.ok(hashes.includes(createHash("sha256").update(secrets[2]).digest("hex")));
    for (const secret of secrets) assert.ok(!hashes.includes(secret));
    assert.ok(hashes.every((h) => /^[0-9a-f]{64}$/.test(h)));
  });

  test("com sessão valem o cliente e o número dela; sem sessão a ficha não muda e o pedido fica por confirmar", async () => {
    const { token, id } = await enter("+351917000020");
    const mine = { seenCustomerId: id, useCredits: true };
    const own = await orderRow(await send({ ...mine, date: days[20], phone: "917999999", name: "Maria Dona", address: "Rua da Dona" }, undefined, token));
    assert.deepEqual([own.customerId, own.customerPhone, own.phoneVerified, own.useCredits], [id, "+351917000020", true, true]);
    assert.equal((await row(id)).lastAddress, "Rua da Dona");

    const results: OrderResult[] = [];
    for (let i = 0; i < 4; i++) results.push(await send({ phone: "917000020", date: days[21 + i], name: "Estranho", address: "Outra", useCredits: true }));
    const stranger = await orderRow(results[0]);
    assert.deepEqual([stranger.customerId, stranger.phoneVerified, stranger.useCredits, stranger.address], [id, false, false, "Outra"]);
    assert.deepEqual([(await row(id)).name, (await row(id)).lastAddress], ["Maria Dona", "Rua da Dona"]);
    // O limite de quem não confirmou não bloqueia o dono do número.
    assert.deepEqual(reasons([await send({ phone: "917000020", date: days[25] })]), ["limite"]);
    assert.equal((await send({ ...mine, date: days[25] }, undefined, token)).ok, true);
  });

  test("se a sessão não é a que a página mostrava, recusa sem gravar; a mesma chave devolve o pedido feito", async () => {
    const { token, id } = await enter("+351917000030");
    const key = randomUUID();
    const placed = await send({ seenCustomerId: id, date: days[26], key }, undefined, token);
    assert.ok(placed.ok);
    const count = await total();
    for (const [seenCustomerId, cookie] of [[null, token], [id + 1, token], [id, null], [id, "inventado"]] as const)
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

    const edit = { name: "Ana", address: null, zoneId: null, notes: null };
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

    const placed = await send({ seenCustomerId: kept.id, date: days[27] }, undefined, gone.token);
    assert.equal((await orderRow(placed)).customerPhone, "+351917000042");
    await db.update(t.orders).set({ status: "arquivado" }).where(eq(t.orders.customerId, kept.id));
    assert.deepEqual(await db.transaction((tx) => eraseCustomer(tx, kept.id)), { ok: true });
    assert.deepEqual([await session(kept.token), await session(gone.token)], [null, null]);
    assert.equal(await db.$count(t.loginCodes, sql`${t.loginCodes.phone} in ('+351917000041', '+351917000042')`), 0);
    assert.equal((await orderRow(placed)).phoneVerified, null);
  });

  test("mudar o telemóvel de um pedido no admin retira a confirmação; o resto não", async () => {
    const { token, id } = await enter("+351917000050");
    const placed = await send({ seenCustomerId: id, date: days[28] }, undefined, token);
    assert.ok(placed.ok);
    const orderId = placed.id;
    for (const [phone, expected] of [["917000050", true], ["917000051", null]] as const) {
      const view: OrderView = (await getOrder(db, orderId))!;
      const draft = parseDraft({ ...view, phone, name: "Outro", items: view.lines.map(({ id, quantity }) => ({ id, quantity })), fee: euroInput(view.amounts.feeCents), discount: "" });
      assert.deepEqual(await db.transaction((tx) => updateOrder(tx, view.id, view.version, draft)), { ok: true });
      assert.equal((await getOrder(db, orderId))!.phoneVerified, expected);
    }
  });

  /* Só a sobremesa do pedido de exemplo, com o total certo. */
  const dessertOnly = async () => {
    const shop = shopData(await readCatalog(db), null, (await readSettings(db)).poke);
    const entries = order.entries.filter((e) => "productId" in e.ref);
    const fee = (await readZones(db)).find((z) => z.id === order.zoneId)!.feeCents;
    return { entries, seenTotalCents: resolveCart(entries, shop).totals.totalCents + fee };
  };

  test("o menu limita o dia de entrega só a quem tem itens dele", async () => {
    try {
      await setMenu(today, days[12]);
      const outside = await send({ date: days[13] });
      assert.equal(!outside.ok && outside.reason, "dia");
      assert.deepEqual(!outside.ok && outside.reason === "dia" && outside.shop.menu, { startsOn: today, endsOn: days[12] });
      assert.equal((await send({ date: days[13], ...await dessertOnly() })).ok, true);
      assert.equal((await send({ date: days[12] })).ok, true); // o último dia conta

      await setMenu(today, today); // sem antecedência possível, já não sobra nenhum dia
      assert.deepEqual(reasons(await Promise.all(days.slice(12, 15).map((date) => send({ date })))), ["dia", "dia", "dia"]);
      assert.equal((await send({ date: days[14], ...await dessertOnly() })).ok, true);
    } finally {
      await allDays();
    }
  });

  test("sem menu no site recusam-se os itens dele e o resto vende-se", async () => {
    try {
      for (const [from, to] of [[-9, -1], [1, 9]]) { // terminou ontem; abre amanhã
        await setMenu(addDays(today, from), addDays(today, to));
        assert.equal(await readActiveMenu(db, new Date()), null);
        const refused = await send({ date: days[15] });
        assert.equal(!refused.ok && refused.reason, "catalogo");
        assert.equal((await send({ date: days[15], ...await dessertOnly() })).ok, true);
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
