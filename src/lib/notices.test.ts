import assert from "node:assert/strict";
import test from "node:test";
import { exampleOrder, isUncertain, noticeBlock, noticeError, noticeParams, noticeState, noticeTemplates, renderNotice, replyCommand, replyText } from "./notices.ts";

const team = "+351911111111";
const plain = (texts: string[]) => texts.map((t) => t.replace(/\u00a0/g, " "));
const pay = (o: Partial<typeof exampleOrder>) => plain(noticeParams("confirmado", { ...exampleOrder, ...o }, team))[3];

test("valores dos modelos: um por variável, nunca vazios nem com quebras de linha", () => {
  assert.deepEqual(plain(noticeParams("confirmado", exampleOrder, team)), ["Maria", "K7QF2M", "segunda-feira, 4 de janeiro", "faltam 30,00 €", "+351 911 111 111"]);
  assert.deepEqual(noticeParams("a_caminho", exampleOrder, team), ["Maria", "K7QF2M", "+351 911 111 111"]);
  const name = (customerName: string | null) => noticeParams("a_caminho", { ...exampleOrder, customerName }, team)[0];
  assert.deepEqual([name("  Ana\nMaria"), name(""), name(null), name("x".repeat(90)).length], ["Ana", "cliente", "cliente", 40]);
  for (const kind of ["confirmado", "a_caminho"] as const) {
    const { body } = noticeTemplates[kind];
    assert.equal(new Set(body.match(/\{\{\d\}\}/g)).size, noticeParams(kind, exampleOrder, team).length);
    assert.doesNotMatch(body, /^\{\{|\}\}$/); // a Meta recusa um modelo que comece ou acabe numa variável
    assert.doesNotMatch(renderNotice(kind, noticeParams(kind, exampleOrder, team)), /[{}]|undefined/);
  }
});

test("pagamento: por pagar, com créditos em parte e tudo pago", () => {
  assert.equal(pay({}), "faltam 30,00 €");
  assert.equal(pay({ creditCents: 1000 }), "faltam 20,00 €, já com os teus créditos descontados");
  assert.equal(pay({ creditCents: 3000 }), "já está pago");
  assert.equal(pay({ receivedCents: 3000 }), "já está pago");
  assert.equal(pay({ creditCents: 1000, receivedCents: 2000 }), "já está pago");
});

test("quem não recebe, e porquê", () => {
  const ok = { customerId: 1, customerPhone: team, noticesConsent: true, idempotencyKey: "x", phoneVerified: false, stopped: false };
  assert.equal(noticeBlock(ok), null); // sem se identificar também recebe
  assert.equal(noticeBlock({ ...ok, phoneVerified: true }), null);
  assert.match(noticeBlock({ ...ok, customerId: null, customerPhone: null })!, /apagado/);
  assert.match(noticeBlock({ ...ok, stopped: true })!, /parar/);
  assert.match(noticeBlock({ ...ok, noticesConsent: false })!, /frase/);
  assert.match(noticeBlock({ ...ok, noticesConsent: false, idempotencyKey: null, phoneVerified: null })!, /equipa/);
  assert.match(noticeBlock({ ...ok, noticesConsent: false, phoneVerified: null })!, /telemóvel mudado/);
});

test("PARAR e VOLTAR só quando são a mensagem inteira", () => {
  for (const text of ["PARAR", "parar.", " Parar! ", "«stop»", "STOP 🙏", "pára\nr".replace("\n", "")]) assert.equal(replyCommand(text), "parar", text);
  assert.equal(replyCommand("Voltar!!"), "voltar");
  for (const text of ["", "cancelar", "quero parar", "parar o pedido", "podem voltar amanhã?", "para"]) assert.equal(replyCommand(text), null, text);
  assert.match(replyText("outra", team), /\+351 911 111 111: https:\/\/wa\.me\/351911111111$/);
});

test("erros: motivo em português, e os que podem ter chegado", () => {
  assert.match(noticeError("131026"), /não tem WhatsApp/);
  assert.equal(noticeError("999"), "A Meta recusou (código 999)");
  assert.deepEqual(["timeout", "rede", "sem_resposta", "502", "131026", "expirou", null].map(isUncertain), [true, true, true, true, false, false, false]);
  const now = new Date();
  const claimed = (seconds: number) => noticeState({ status: "falhou", error: "sem_resposta", claimedAt: new Date(now.getTime() - seconds * 1000) }, now);
  assert.deepEqual([claimed(5), claimed(61)], ["a_enviar", "falhou"]);
});
