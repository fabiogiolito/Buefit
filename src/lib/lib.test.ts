import assert from "node:assert/strict";
import test from "node:test";
import { parsePrices, parseWeeks } from "../../scripts/legacy.ts";
import { addWeeks, formatDate, isDate, isoWeek, lisbonNow, weekStart } from "./dates.ts";
import { deliveryDays, firstDeliveryDate, type DeliveryRules } from "./delivery.ts";
import { fillTemplate, formatEuro, orderNumber, parseEuro } from "./format.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { normalizePhone } from "./phone.ts";

test("euros", () => {
  assert.equal(formatEuro(760), "7,60\u00a0€");
  assert.equal(formatEuro(-0), "0,00\u00a0€");
  assert.deepEqual(["7,60", "7.6", "7 €", "0,05", "", "7,605", "-1", "abc"].map(parseEuro), [760, 760, 700, 5, null, null, null, null]);
});

test("número e modelos de mensagem", () => {
  assert.equal(orderNumber(42), "#0042");
  assert.equal(orderNumber(12345), "#12345");
  assert.equal(fillTemplate("{numero} {nome} {x}", { numero: "#0042", nome: "$& {numero}" }), "#0042 $& {numero} {x}");
});

test("semana ISO, com a passagem de ano pela semana 53", () => {
  assert.deepEqual(isoWeek("2026-12-29"), { year: 2026, week: 53 });
  assert.deepEqual(isoWeek("2027-01-03"), { year: 2026, week: 53 });
  assert.deepEqual(isoWeek("2027-01-04"), { year: 2027, week: 1 });
  assert.deepEqual(isoWeek("2024-12-30"), { year: 2025, week: 1 });
  assert.equal(weekStart(2026, 33), "2026-08-10");
  assert.deepEqual(addWeeks(2026, 33, 20), { year: 2026, week: 53 });
  assert.deepEqual(addWeeks(2026, 33, 21), { year: 2027, week: 1 });
});

test("datas em Lisboa", () => {
  assert.deepEqual(lisbonNow(new Date("2026-07-01T23:30:00Z")), { date: "2026-07-02", time: "00:30" });
  assert.deepEqual(lisbonNow(new Date("2026-12-29T23:30:00Z")), { date: "2026-12-29", time: "23:30" });
  assert.equal(formatDate("2026-12-29"), "terça-feira, 29 de dezembro");
  assert.deepEqual(["2026-02-28", "2026-02-30", "2026-2-1", "x"].map(isDate), [true, false, false, false]);
});

test("telemóvel", () => {
  for (const ok of ["911832176", "911 832 176", "+351 911-832-176", "00351911832176", "351911832176"]) assert.equal(normalizePhone(ok), "+351911832176");
  assert.equal(normalizePhone("+55 11 91234-5678"), "+5511912345678");
  for (const bad of ["", "91183217", "211234567", "+351211234567", "9118321760", "+0123456789", "abc"]) assert.equal(normalizePhone(bad), null);
});

test("dias de entrega", () => {
  const rules: DeliveryRules = { weekdays: [1, 2, 3, 4, 5], dailyCapacity: 2, minDays: 1, cutoffTime: "18:00:00", horizonDays: 7 };
  const at = (time: string) => new Date(`2026-12-29T${time}:00Z`); // terça-feira; no inverno Lisboa = UTC
  assert.equal(firstDeliveryDate(rules, at("17:59")), "2026-12-30");
  assert.equal(firstDeliveryDate(rules, at("18:00")), "2026-12-31");

  const days = deliveryDays({
    rules, now: at("10:00"),
    exceptions: [{ date: "2027-01-01", closed: true, capacity: null }, { date: "2027-01-02", closed: false, capacity: 5 }, { date: "2027-01-04", closed: false, capacity: 0 }],
    booked: { "2026-12-30": 1, "2026-12-31": 2, "2027-01-02": 4 },
  });
  assert.deepEqual(days.map((d) => [d.date.slice(5), d.reason]), [
    ["12-29", "antecedencia"], ["12-30", null], ["12-31", "cheio"], ["01-01", "fechado"],
    ["01-02", null], ["01-03", "fechado"], ["01-04", "cheio"], ["01-05", null],
  ]);
});

test("palavra-passe", async () => {
  const hash = await hashPassword("uma frase comprida");
  assert.equal(await verifyPassword("uma frase comprida", hash), true);
  assert.equal(await verifyPassword("outra frase", hash), false);
});

test("importação: chaves repetidas e patamares comentados", () => {
  const block = (key: string, dish: string) => `'${key}': { marmitas: ['${dish}'], sopas: [], sumos: [] },\n`;
  const weeks = parseWeeks(`const WEEKS = {\n${block("2026-48", "a")} // ${block("2026-49", "x")}${block("2026-48", "b")}};`);
  assert.deepEqual(weeks.map((w) => [w.key, w.marmitas[0]]), [["2026-48", "a"], ["2026-48", "b"]]);

  const tiers = parsePrices("const PRECOS = { semanal: { M: {\n 1: 7.60,\n // 5: 38,\n 10: 74 } }, propria: {}, poke: { 1: 10 }, sobremesa: {}, sopa: {}, sumo: {} };");
  assert.deepEqual(tiers.map((t) => [t.group, t.quantity, t.price, t.active]), [["semanal", 1, 7.6, true], ["semanal", 5, 38, false], ["semanal", 10, 74, true], ["poke", 1, 10, true]]);
});
