import assert from "node:assert/strict";
import test from "node:test";
import { dueText, creditMessage, messageTotal, moneyDetail, paidAtOn, paymentAfter, settle, tradePart, type Payment } from "./credits.ts";

const plain = (text: string | null | undefined) => text?.replace(/\u00a0/g, " ");

test("settle: sem saldo, parcial, total, já pago, e o total a subir e a descer", () => {
  const run = (o: number[], r: [boolean, boolean, number]) => {
    const { creditCents, dueCents } = settle({ totalCents: o[0], receivedCents: o[1], creditCents: o[2] }, { active: r[0], draw: r[1], balanceCents: r[2] });
    return [creditCents, dueCents];
  };
  assert.deepEqual(run([4000, 0, 0], [true, true, 0]), [0, 4000]);
  assert.deepEqual(run([4000, 0, 0], [true, true, 1000]), [1000, 3000]);
  assert.deepEqual(run([4000, 0, 0], [true, true, 9000]), [4000, 0]);
  assert.deepEqual(run([4000, 4000, 0], [true, true, 9000]), [0, 0]); // já pago em dinheiro
  assert.deepEqual(run([4000, 3000, 0], [true, true, 9000]), [1000, 0]);
  assert.deepEqual(run([5000, 0, 4000], [true, false, 9000]), [4000, 1000]); // editar nunca vai buscar mais
  assert.deepEqual(run([5000, 0, 4000], [true, true, 9000]), [5000, 0]);
  assert.deepEqual(run([2500, 0, 4000], [true, false, 0]), [2500, 0]);
  assert.deepEqual(run([2500, 3000, 1000], [true, false, 0]), [0, 0]); // recebido a mais
  assert.deepEqual(run([4000, 1000, 3000], [false, true, 9000]), [0, 3000]);
});

test("tradePart: gasta primeiro a troca e devolve primeiro o pago antes", () => {
  assert.equal(tradePart({ creditCents: 0, tradeCreditCents: 0 }, 3000, 1000), 1000);
  assert.equal(tradePart({ creditCents: 0, tradeCreditCents: 0 }, 800, 1000), 800);
  assert.equal(tradePart({ creditCents: 3000, tradeCreditCents: 1000 }, 3500, 200), 1200);
  assert.equal(tradePart({ creditCents: 3000, tradeCreditCents: 1000 }, 1500, 0), 1000);
  assert.equal(tradePart({ creditCents: 3000, tradeCreditCents: 1000 }, 400, 0), 400);
  assert.equal(tradePart({ creditCents: 3000, tradeCreditCents: 1000 }, 3000, 500), 1000);
});

test("paymentAfter: fica pago quando nada falta e deixa de estar quando falta", () => {
  const now = new Date("2026-12-30T23:30:00Z");
  const old = paidAtOn("2026-12-01");
  const run = (payment: Payment, paymentMethodId: number | null, receivedCents: number, creditCents: number, dueCents: number) =>
    paymentAfter({ ...payment, paymentMethodId, receivedCents }, { creditCents, dueCents }, now);
  const open: Payment = { paymentStatus: "por_combinar", paidAt: null };
  const paid: Payment = { paymentStatus: "pago", paidAt: old };
  assert.deepEqual(run(open, null, 0, 4000, 0), { paymentStatus: "pago", paidAt: paidAtOn("2026-12-30") });
  assert.deepEqual(run(open, null, 0, 1000, 3000), open);
  assert.deepEqual(run(open, null, 0, 0, 0), open); // pedido de zero euros
  assert.deepEqual(run(paid, 1, 4000, 0, 0), paid);
  assert.deepEqual(run(paid, 1, 0, 0, 4000), { paymentStatus: "a_cobrar", paidAt: null });
  assert.deepEqual(run(paid, null, 3000, 0, 1000), { paymentStatus: "a_cobrar", paidAt: null });
  assert.deepEqual(run(paid, null, 0, 0, 4000), open);
});

test("textos: notificação, detalhe do pedido e {total} das mensagens", () => {
  assert.deepEqual([[0, 0], [1000, 1000], [0, 7400]].map(([creditCents, receivedCents]) => dueText({ totalCents: 7400, creditCents, receivedCents }).replaceAll("\u00a0", " ")),
    ["74,00 € por cobrar", "74,00 € · faltam 54,00 €", "74,00 € · pago"]);
  assert.equal(plain(creditMessage({ beforeCents: 0, afterCents: 1000, dueCents: 3000 })), "Descontados 10,00 € de créditos. Faltam 30,00 €.");
  assert.equal(plain(creditMessage({ beforeCents: 1000, afterCents: 0, dueCents: 4000 })), "Devolvidos 10,00 € ao saldo.");
  assert.equal(creditMessage({ beforeCents: 1000, afterCents: 1000, dueCents: 0 }), undefined);
  assert.equal(plain(moneyDetail({ totalCents: 4000, creditCents: 1000, receivedCents: 0 })), "10,00 € em créditos · faltam 30,00 €");
  assert.equal(moneyDetail({ totalCents: 4000, creditCents: 0, receivedCents: 4000 }), null);
  assert.deepEqual([[4000, 1000, 0], [4000, 1000, 3000], [4000, 0, 4000], [4000, 4000, 0]].map(([totalCents, creditCents, receivedCents]) => messageTotal({ totalCents, creditCents, receivedCents })), [3000, 3000, 4000, 0]);
});
