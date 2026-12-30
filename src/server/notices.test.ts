/* Contra a base de dados de testes, sempre com envio falso. Ver orders.test.ts. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import test, { after, before, beforeEach, describe } from "node:test";
import { eq, sql } from "drizzle-orm";
import { addDays, lisbonNow } from "@/lib/dates";
import type { ClaimedNotice, SendResult } from "@/db/notices";
import type { OrderStatus } from "@/lib/orders";

const source = /@?(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "") ? process.env.DATABASE_URL : undefined;

describe("avisos por WhatsApp", { skip: !source && "sem Postgres local em DATABASE_URL" }, async () => {
  if (!source) return;
  const url = new URL(source);
  url.pathname = `${url.pathname.replace(/_test$/, "")}_avisos_test`; // à parte: os ficheiros de teste correm ao mesmo tempo
  process.env.DATABASE_URL = url.href;
  process.env.WHATSAPP_PHONE_NUMBER_ID = "555";

  const { db } = await import("@/db");
  const t = await import("@/db/schema");
  const { eraseCustomer } = await import("@/db/customers");
  const { setDispatched } = await import("@/db/agenda");
  const { changeStatus, getOrder, listOrders, orderAlerts, parseFilters, restoreOrder } = await import("@/db/orders");
  const { retryNotice, setStopped } = await import("@/db/notices");
  const { sendDueNotices } = await import("./notices");
  const { handleWebhook, validSignature } = await import("./whatsapp-webhook");

  const today = lisbonNow().date;
  let zoneId: number;
  let phones = 920000000;
  const sent: ClaimedNotice[] = [];
  const fake = (result: SendResult = "enviado") => async (notice: ClaimedNotice): Promise<SendResult> => { sent.push(notice); return result; };
  const later = (seconds: number) => () => new Date(Date.now() + seconds * 1000);
  /* Como se já tivessem passado os 30 segundos. */
  const send = (result?: SendResult, seconds = 31) => sendDueNotices(fake(result), later(seconds));

  const setNotices = (confirmed: boolean, onTheWay: boolean) => db.insert(t.settings).values({ key: "notices", value: { confirmed, onTheWay } })
    .onConflictDoUpdate({ target: t.settings.key, set: { value: { confirmed, onTheWay } } });
  const make = async (values: Partial<typeof t.orders.$inferInsert> = {}) => {
    const customerPhone = values.customerPhone === undefined ? `+351${phones++}` : values.customerPhone;
    const [customer] = customerPhone ? await db.insert(t.customers).values({ phone: customerPhone, name: "Maria" }).onConflictDoUpdate({ target: t.customers.phone, set: { name: "Maria" } }).returning() : [];
    const [order] = await db.insert(t.orders).values({
      token: randomUUID(), idempotencyKey: randomUUID(), status: "recebido", customerId: customer?.id ?? null, customerName: "Maria Teste", phoneVerified: false, noticesConsent: true,
      zoneId, zoneName: "Zona", address: "", deliveryDate: addDays(today, 3), subtotalCents: 3000, discountCents: 0, deliveryFeeCents: 0, totalCents: 3000, ...values, customerPhone,
    }).returning();
    return order;
  };
  const move = async (id: number, from: OrderStatus, to: OrderStatus) => {
    const result = await changeStatus(db, id, from, to, null);
    assert.ok(result.ok);
    return result.notice;
  };
  const rows = (id: number) => db.select().from(t.orderNotices).where(eq(t.orderNotices.orderId, id));
  const status = async (id: number) => (await rows(id)).map((n) => n.status);

  before(async () => {
    for (const script of ["migrate", "seed"]) execFileSync(process.execPath, [`scripts/${script}.ts`], { env: process.env });
    [{ id: zoneId }] = await db.select().from(t.zones).limit(1);
    await db.update(t.settings).set({ value: sql`${t.settings.value} || '{"whatsapp":"911 111 111"}'` }).where(eq(t.settings.key, "contacts"));
  });
  beforeEach(async () => {
    await db.execute(sql`truncate orders, customers, order_notices, whatsapp_contacts restart identity cascade`);
    await setNotices(true, true);
    sent.length = 0;
  });
  after(() => db.$client.end());

  test("aprovar, anular e voltar a aprovar dentro da espera envia um só; anular e esperar não envia", async () => {
    const { id, token } = await make();
    assert.equal(await move(id, "recebido", "aprovado"), true);
    await send("enviado", 5);
    assert.equal(sent.length, 0); // ainda dentro da espera
    assert.equal(await move(id, "aprovado", "recebido"), false);
    assert.equal(await move(id, "recebido", "em_preparacao"), true); // saltar um passo também confirma
    await send();
    await send();
    assert.deepEqual(sent.map((n) => [n.kind, n.token, n.params[0]]), [["confirmado", token, "Maria"]]);
    assert.deepEqual(await status(id), ["enviado"]);

    const other = await make();
    await move(other.id, "recebido", "aprovado");
    await move(other.id, "aprovado", "recebido");
    await send();
    assert.equal(sent.length, 1);
    assert.deepEqual(await status(other.id), []);
  });

  test("depois de enviado não repete: nem ao anular e aprovar, nem ao arquivar e repor", async () => {
    const { id } = await make();
    await move(id, "recebido", "aprovado");
    await send();
    await move(id, "aprovado", "recebido");
    assert.equal(await move(id, "recebido", "aprovado"), false);
    await move(id, "aprovado", "arquivado");
    assert.ok((await restoreOrder(db, id, null!)).ok);
    await send();
    assert.equal(sent.length, 1);

    // Repor um pedido que nunca teve aviso também não cria um; entregar diretamente não avisa.
    const old = await make({ status: "aprovado" });
    await move(old.id, "aprovado", "arquivado");
    assert.ok((await restoreOrder(db, old.id, null!)).ok);
    const direct = await make();
    assert.equal(await move(direct.id, "recebido", "entregue"), false);
    assert.deepEqual([await status(old.id), await status(direct.id)], [[], []]);
  });

  test("em simultâneo: dois envios e dois reenvios saem uma só vez", async () => {
    for (let i = 0; i < 7; i++) await move((await make()).id, "recebido", "aprovado");
    await Promise.all([send({ error: "190" }), send({ error: "190" }), send({ error: "190" })]);
    assert.equal(new Set(sent.map((n) => n.id)).size, 7);
    assert.equal(sent.length, 7);
    const [first] = sent;
    assert.equal(await retryNotice(db, first.id), false); // a tentativa tem menos de um minuto
    const now = later(120)();
    assert.deepEqual((await Promise.all([1, 2].map(() => retryNotice(db, first.id, now)))).sort(), [false, true]);
    await Promise.all([send("enviado", 121), send("enviado", 121)]);
    assert.deepEqual([sent.length, sent.at(-1)!.attempt], [8, 2]);
  });

  test("um envio que falha ou rebenta não mexe no pedido, e nunca se repete sozinho", async () => {
    const refused = await make();
    await move(refused.id, "recebido", "aprovado");
    await send({ error: "131026" });
    const broken = await make();
    await move(broken.id, "recebido", "aprovado");
    await sendDueNotices(async () => { throw new Error("rebentou"); }, later(31));
    await send();
    assert.equal(sent.length, 1);
    assert.deepEqual((await Promise.all([refused, broken].map((o) => rows(o.id)))).flat().map((n) => [n.status, n.error]), [["falhou", "131026"], ["falhou", "sem_resposta"]]);
    assert.equal((await getOrder(db, broken.id))!.status, "aprovado");

    // O alerta da lista: a tentativa a decorrer conta só depois de um minuto.
    await db.update(t.orderNotices).set({ claimedAt: new Date() }).where(eq(t.orderNotices.orderId, broken.id));
    assert.equal((await orderAlerts(db, today)).failedNotices, 1);
    await db.update(t.orderNotices).set({ claimedAt: new Date(Date.now() - 61_000) }).where(eq(t.orderNotices.orderId, broken.id));
    assert.equal((await orderAlerts(db, today)).failedNotices, 2);
    const listed = await listOrders(db, parseFilters({ aviso: "avisos-falhados" }), today);
    assert.deepEqual(listed.orders.map((o) => o.id), [refused.id, broken.id]);
  });

  test("atraso de mais de 12 horas não sai sozinho, mas pode reenviar-se", async () => {
    const { id } = await make();
    await move(id, "recebido", "aprovado");
    await send("enviado", 12.1 * 3600);
    const [notice] = await rows(id);
    assert.deepEqual([sent.length, notice.status, notice.error], [0, "falhou", "expirou"]);
    assert.equal(await retryNotice(db, notice.id), true);
    await send();
    assert.deepEqual(await status(id), ["enviado"]);
  });

  test("quem recebe: identificado ou não; os outros casos não", async () => {
    const approve = async (values: Parameters<typeof make>[0], from: OrderStatus = "recebido") => move((await make({ status: from, ...values })).id, from, "aprovado");
    assert.equal(await approve({ phoneVerified: true }), true);
    assert.equal(await approve({}), true);
    assert.equal(await approve({}, "criado"), true); // aprovar diretamente prova que a mensagem chegou
    assert.equal(await approve({ noticesConsent: false, idempotencyKey: null, phoneVerified: null }), false); // à mão ou importado
    assert.equal(await approve({ noticesConsent: false }), false); // antes de a função existir
    assert.equal(await approve({ customerPhone: null }), false); // cliente apagado
    assert.equal(await approve({ deliveryDate: addDays(today, -1) }), false); // a entrega já passou
    const stopped = await make();
    await db.transaction((tx) => setStopped(tx, stopped.customerId!, true));
    assert.equal(await move(stopped.id, "recebido", "aprovado"), false);
    assert.match((await getOrder(db, stopped.id))!.notices.block!, /parar/);

    // A equipa muda o telemóvel durante a espera: updateOrder() tira a autorização, ver orders.test.ts.
    const changed = await make();
    await move(changed.id, "recebido", "aprovado");
    await db.update(t.orders).set({ noticesConsent: false, phoneVerified: null }).where(eq(t.orders.id, changed.id));
    await send();
    assert.equal(sent.length, 3);
    assert.deepEqual(await status(changed.id), []);
  });

  test("desligado não cria nada, e ligar depois também não", async () => {
    await setNotices(false, true);
    const { id } = await make();
    assert.equal(await move(id, "recebido", "aprovado"), false);
    await setNotices(true, true);
    await send();
    assert.equal(sent.length, 0);

    // Desligar durante a espera também trava.
    const other = await make();
    await move(other.id, "recebido", "aprovado");
    await setNotices(false, false);
    await send();
    assert.deepEqual([sent.length, await status(other.id)], [0, []]);
  });

  test("sem chaves fica simulado, e é definitivo", async () => {
    const { id } = await make();
    await move(id, "recebido", "aprovado");
    await sendDueNotices(undefined, later(31));
    await send();
    const [notice] = (await getOrder(db, id))!.notices.list;
    assert.deepEqual([sent.length, notice.state], [0, "simulado"]);
    assert.match(notice.text!, /^Olá Maria! O teu pedido \w{6} da Bué FIT! está confirmado/);
  });

  test("a caminho: só hoje e na rota, sem mudar a versão; outro dia pode ter outro aviso", async () => {
    const tomorrow = await make({ status: "aprovado", deliveryDate: addDays(today, 1) });
    const first = await make({ status: "aprovado", deliveryDate: today });
    const second = await make({ status: "em_preparacao", deliveryDate: today, noticesConsent: false, idempotencyKey: null });
    const done = await make({ status: "entregue", deliveryDate: today });
    const all = [tomorrow, first, second, done].map((o) => o.id);
    const { version } = (await getOrder(db, first.id))!;
    assert.deepEqual(await setDispatched(db, all, today, true), { ids: [first.id, second.id], notices: 1, notified: 0 });
    assert.deepEqual((await setDispatched(db, all, today, true)).ids, []); // já marcadas
    assert.deepEqual((await setDispatched(db, all, addDays(today, 1), true)).ids, []);
    assert.equal((await getOrder(db, first.id))!.version, version);

    // Desfazer a tempo não envia; marcar outra vez envia uma.
    assert.equal((await setDispatched(db, [first.id], today, false)).notified, 0);
    await send();
    assert.equal(sent.length, 0);
    assert.equal((await setDispatched(db, [first.id], today, true)).notices, 1);
    await send();
    assert.equal((await setDispatched(db, [first.id], today, false)).notified, 1);
    assert.equal((await setDispatched(db, [first.id], today, true)).notices, 0);
    await send();
    assert.equal(sent.length, 1);

    // Mudar o dia limpa a marca; de volta à rota noutro dia, sai outro.
    await move(first.id, "aprovado", "recebido");
    const day = addDays(today, 7);
    const moved = await changeStatus(db, first.id, "recebido", "aprovado", null, { from: today, to: day });
    assert.ok(moved.ok);
    const [row] = await db.select().from(t.orders).where(eq(t.orders.id, first.id));
    assert.equal(row.dispatchedAt, null);
    const then = new Date(Date.now() + 7 * 864e5);
    assert.equal((await setDispatched(db, [first.id], day, true, then)).notices, 1);
    assert.equal((await rows(first.id)).filter((n) => n.kind === "a_caminho").length, 2);
  });

  /* ---------- Webhook ---------- */

  const seconds = (date: Date) => String(Math.floor(date.getTime() / 1000));
  const envelope = (value: object, id = "555", display = "351922222222") => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: id, display_phone_number: display }, ...value } }] }] });
  const report = (id: number, attempt: number, state: string, code?: number) =>
    handleWebhook(envelope({ statuses: [{ status: state, timestamp: seconds(new Date()), biz_opaque_callback_data: `aviso:${id}:${attempt}`, ...(code && { errors: [{ code }] }) }] }));
  const write = (from: string | undefined, body: string, at = new Date(), extra: { display?: string; now?: Date; type?: string } = {}) =>
    handleWebhook(envelope({ messages: [{ ...(from && { from }), from_user_id: "PT.123abc", timestamp: seconds(at), type: extra.type ?? "text", text: { body } }] }, "555", extra.display), extra.now);

  test("webhook: a assinatura é a do corpo inteiro", () => {
    const body = Buffer.from('{"a":"é"}');
    const good = `sha256=${createHmac("sha256", "segredo").update(body).digest("hex")}`;
    assert.equal(validSignature(body, good, "segredo"), true);
    for (const [content, header, secret] of [[body, good, "outro"], [Buffer.from("{}"), good, "segredo"], [body, null, "segredo"], [body, "sha256=", "segredo"], [body, `${good}00`, "segredo"]] as const)
      assert.equal(validSignature(content, header, secret), false);
  });

  test("webhook: estados repetidos, fora de ordem e de uma tentativa antiga", async () => {
    const { id } = await make();
    await move(id, "recebido", "aprovado");
    await send({ error: "timeout" });
    const [{ id: notice }] = await rows(id);
    assert.ok((await getOrder(db, id))!.notices.list[0].uncertain);
    await report(notice, 1, "sent"); // afinal tinha chegado à Meta
    assert.deepEqual(await status(id), ["enviado"]);
    await report(notice, 1, "failed", 131026);
    assert.deepEqual((await rows(id)).map((n) => [n.status, n.error]), [["falhou", "131026"]]);
    await report(notice, 1, "sent"); // atrasado: a falha vale mais
    assert.deepEqual(await status(id), ["falhou"]);

    assert.equal(await retryNotice(db, notice, later(120)()), true);
    await report(notice, 1, "failed", 131026); // repetida: não trava o reenvio
    await send("enviado", 121);
    await report(notice, 1, "failed", 131026); // da tentativa antiga
    assert.deepEqual(await status(id), ["enviado"]);
    await report(notice, 2, "read");
    await report(notice, 2, "delivered");
    await report(notice, 2, "sent");
    await report(notice, 2, "failed", 131026);
    assert.deepEqual((await rows(id)).map((n) => [n.status, n.error]), [["entregue", null]]);

    // De outro número, ou sem o nosso marcador, não conta; lixo não rebenta.
    const other = await make();
    await move(other.id, "recebido", "aprovado");
    await send();
    const [{ id: untouched }] = await rows(other.id);
    await handleWebhook(envelope({ statuses: [{ status: "delivered", biz_opaque_callback_data: `aviso:${untouched}:1` }] }, "999"));
    await handleWebhook(envelope({ statuses: [{ status: "delivered" }, null] }));
    for (const junk of [null, 3, {}, { entry: "x" }, { entry: [null, { changes: [{}] }] }]) assert.deepEqual(await handleWebhook(junk), { ok: true, replies: [] });
    assert.deepEqual(await status(other.id), ["enviado"]);
  });

  test("webhook: o estado que chega antes de o envio acabar não se perde", async () => {
    const { id } = await make();
    await move(id, "recebido", "aprovado");
    await sendDueNotices(async (n) => { await report(n.id, n.attempt, "delivered"); return "enviado"; }, later(31));
    assert.deepEqual(await status(id), ["entregue"]);
  });

  test("webhook: PARAR e VOLTAR confirmam uma vez e valem nos avisos à espera", async () => {
    const order = await make();
    const from = order.customerPhone!.slice(1);
    await move(order.id, "recebido", "aprovado");
    const at = (n: number) => new Date(Date.now() - 60_000 + n * 1000);
    const texts = async (...args: Parameters<typeof write>) => (await write(...args)).replies.map((r) => [r.to, r.text.slice(0, 26)]);
    assert.deepEqual(await texts(from, "Parar.", at(1)), [[order.customerPhone, "Está feito. Não voltas a r"]]);
    assert.deepEqual(await texts(from, "Parar.", at(1)), []); // repetida pela Meta
    await send();
    assert.equal(sent.length, 0);
    assert.equal((await texts(from, "VOLTAR", at(3))).length, 1);
    assert.deepEqual(await texts(from, "PARAR", at(2)), []); // chegou fora de ordem
    assert.equal((await getOrder(db, order.id))!.notices.block, null);

    // No número da equipa não há mais respostas, mas os comandos funcionam.
    assert.deepEqual(await texts(from, "Olá", at(4), { display: "+351 911 111 111" }), []);
    assert.equal((await texts(from, "stop", at(5), { display: "+351 911 111 111" })).length, 1);
  });

  test("webhook: resposta automática sem duplicar, uma a cada 10 minutos", async () => {
    const at = new Date(Date.now() - 1000);
    const first = await write("351930000000", "A que horas chega?", at);
    assert.match(first.replies[0].text, /ninguém lê as respostas.*\+351 911 111 111/);
    assert.equal((await write("351930000000", "A que horas chega?", at)).replies.length, 0);
    assert.equal((await write("351930000000", "?")).replies.length, 0);
    assert.equal((await write("351930000000", "A que horas chega?", at, { now: later(1200)() })).replies.length, 0); // repetida 20 minutos depois
    assert.equal((await write("351930000000", "Então?", later(1200)(), { now: later(1200)() })).replies.length, 1);
    assert.equal((await write("351930000001", "Olá", new Date(Date.now() - 25 * 36e5))).replies.length, 0); // fora das 24 horas
    assert.equal((await write("351930000002", "", new Date(), { type: "reaction" })).replies.length, 0);
    // Quem usa nome de utilizador: sem número não se pode parar, e encaminha-se para a equipa.
    const hidden = await write(undefined, "PARAR");
    assert.deepEqual([hidden.replies[0].to, /ninguém lê/.test(hidden.replies[0].text)], ["PT.123abc", true]);
    const saved = JSON.stringify(await db.select().from(t.whatsappContacts));
    assert.doesNotMatch(saved, /chega|Olá/); // o texto nunca fica
  });

  test("apagar um cliente não deixa o telemóvel em nenhuma tabela", async () => {
    const order = await make({ status: "entregue" });
    const used = await make({ status: "entregue", customerPhone: "+351940000001" }); // um número que só usou num pedido
    await db.update(t.orders).set({ customerId: order.customerId }).where(eq(t.orders.id, used.id));
    await db.delete(t.customers).where(eq(t.customers.id, used.customerId!));
    await write(order.customerPhone!.slice(1), "PARAR");
    await write("351940000001", "Olá");
    assert.deepEqual(await db.transaction((tx) => eraseCustomer(tx, order.customerId!)), { ok: true });
    const tables = (await db.execute<{ name: string }>(sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows;
    for (const { name } of tables) {
      const found = await db.execute(sql`select 1 from ${sql.identifier(name)} x where x::text ~ ${`${order.customerPhone!.slice(1)}|351940000001`} limit 1`);
      assert.equal(found.rows.length, 0, name);
    }
  });
});
