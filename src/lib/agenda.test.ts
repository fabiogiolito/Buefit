import assert from "node:assert/strict";
import test from "node:test";
import { addWeeks, formatRange, isDay, lisbonNow, shortDay, weekdaysText, weekStart, whenText } from "./dates.ts";
import { cutoffFor, cutoffSentence, daysLosingDelivery, dayState, deliveryDays, deliveryList, exceptionRuns, firstDeliveryDate, nextDelivery, type DeliveryException, type DeliveryRules } from "./delivery.ts";
import { fillTemplate, whatsappUrl } from "./format.ts";
import { templateError } from "./messages.ts";
import type { OrderStatus } from "./orders.ts";
import { itemsCount, itemsSummary, mapUrl, routeGroups } from "./route.ts";

const rules: DeliveryRules = { weekdays: [1, 2, 3, 4, 5, 6, 7], dailyCapacity: 10, minDays: 1, cutoffTime: "18:00", horizonDays: 30 };
const accepts = (date: string, now: string, changes: Partial<DeliveryRules> = {}) =>
  deliveryDays({ rules: { ...rules, ...changes }, exceptions: [], booked: {}, now: new Date(now) }).find((d) => d.date === date)!.available;

test("hora limite: até ao minuto antes, com antecedência de 0, 1 e 2 dias", () => {
  for (const [minDays, day] of [[0, "14"], [1, "13"], [2, "12"]] as const) {
    assert.equal(accepts("2027-01-14", `2027-01-${day}T17:59:59Z`, { minDays }), true, `N = ${minDays}, 17:59`);
    assert.equal(accepts("2027-01-14", `2027-01-${day}T18:00:00Z`, { minDays }), false, `N = ${minDays}, 18:00`);
    assert.deepEqual(cutoffFor({ ...rules, minDays }, "2027-01-14"), { date: `2027-01-${day}`, time: "18:00" });
  }
});

test("mudança da hora: o limite é a hora de Lisboa, seja qual for o fuso do servidor", () => {
  const before = process.env.TZ;
  try {
    for (const zone of ["UTC", "America/New_York"]) {
      process.env.TZ = zone;
      assert.equal(new Date(2027, 0, 1).getTimezoneOffset(), zone === "UTC" ? 0 : 300);
      for (const [date, limit] of [["2027-03-28", "2027-03-27T18:00Z"], ["2027-03-29", "2027-03-28T17:00Z"], ["2027-10-31", "2027-10-30T17:00Z"], ["2027-11-01", "2027-10-31T18:00Z"]]) {
        const instant = Date.parse(limit);
        assert.equal(accepts(date, new Date(instant - 1000).toISOString()), true, `${zone} ${date} antes`);
        assert.equal(accepts(date, limit), false, `${zone} ${date} no limite`);
      }
      // 23:30 UTC no verão já é o dia seguinte em Lisboa.
      const { date: today } = lisbonNow(new Date("2027-07-14T23:30:00Z"));
      assert.equal(today, "2027-07-15");
      assert.deepEqual(["2027-07-15", "2027-07-16", "2027-07-17", "2027-07-19"].map((d) => whenText(d, today)), ["hoje", "amanhã", "no sábado, 17 de julho", "na segunda-feira, 19 de julho"]);
      assert.equal(firstDeliveryDate(rules, new Date("2027-07-14T23:30:00Z")), "2027-07-16");
    }
  } finally {
    if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
  }
});

test("semanas e intervalos", () => {
  assert.deepEqual(addWeeks(2026, 53, 1), { year: 2027, week: 1 });
  assert.deepEqual(addWeeks(2027, 1, -1), { year: 2026, week: 53 });
  assert.equal(weekStart(2027, 2), "2027-01-11");
  assert.equal(formatRange("2027-01-11", "2027-01-17", true), "11 a 17 de janeiro de 2027");
  assert.equal(formatRange("2026-12-28", "2027-01-03", true), "28 de dezembro de 2026 a 3 de janeiro de 2027");
  assert.equal(formatRange("2027-08-30", "2027-09-05", true), "30 de agosto a 5 de setembro de 2027");
  assert.equal(formatRange("2027-08-01", "2027-08-15"), "1 a 15 de agosto");
  assert.equal(formatRange("2027-08-01", "2027-08-01"), "1 de agosto");
});

test("frase da hora limite", () => {
  const now = new Date("2027-01-13T10:00:00Z"); // quarta-feira
  assert.equal(cutoffSentence({ rules, exceptions: [] }, now), "Para receber na quinta, 14 de janeiro, encomenda-se até quarta, 13 de janeiro, às 18:00.");
  assert.equal(cutoffSentence({ rules: { ...rules, weekdays: [6] }, exceptions: [] }, now), "Para receber no sábado, 16 de janeiro, encomenda-se até sexta, 15 de janeiro, às 18:00.");
  assert.match(cutoffSentence({ rules: { ...rules, weekdays: [] }, exceptions: [] }, now), /nenhum dia/);
});

test("estado do dia e dias especiais seguidos", () => {
  const closed = (date: string, note: string | null = "Férias"): DeliveryException => ({ date, closed: true, capacity: null, note });
  const plan = { rules: { ...rules, weekdays: [1, 2, 3, 4, 5] }, exceptions: [closed("2027-01-18"), { date: "2027-01-16", closed: false, capacity: 3, note: null }] };
  const now = new Date("2027-01-13T10:00:00Z");
  const state = (date: string, booked = 0) => dayState(date, plan, booked, now).state;
  assert.deepEqual([state("2027-01-13"), state("2027-01-14"), state("2027-01-14", 12), state("2027-01-16"), state("2027-01-16", 3), state("2027-01-17"), state("2027-01-18")],
    ["prazo", "aberto", "cheio", "aberto", "cheio", "sem-entregas", "fechado"]);

  const runs = exceptionRuns([closed("2027-08-02"), closed("2027-07-31"), closed("2027-08-01"), closed("2027-08-03", "Feriado"), closed("2027-08-05", "Feriado")]);
  assert.deepEqual(runs.map((r) => [r.from, r.to, r.note]), [["2027-07-31", "2027-08-02", "Férias"], ["2027-08-03", "2027-08-03", "Feriado"], ["2027-08-05", "2027-08-05", "Feriado"]]);
});

test("dias que ficam sem entregas e já têm pedidos", () => {
  const today = "2027-01-13";
  const order = (deliveryDate: string, status: OrderStatus = "confirmado") => ({ deliveryDate, status });
  const orders = [order("2027-01-12"), order("2027-01-14"), order("2027-01-14", "criado"), order("2027-01-15", "cancelado"), order("2027-01-18", "entregue"), order("2027-01-19", "criado"), order("2027-01-21"), order("2027-01-23")];
  const extra: DeliveryException = { date: "2027-01-23", closed: false, capacity: 5 };
  const before = { rules: { ...rules, weekdays: [1, 2, 3, 4, 5] }, exceptions: [extra] };
  const close = (...dates: string[]) => ({ ...before, exceptions: [extra, ...dates.map((date) => ({ date, closed: true, capacity: null }))] });
  const lost = (after: typeof before) => daysLosingDelivery(before, after, orders, today);
  assert.deepEqual(lost(close("2027-01-14")), ["2027-01-14"]); // folga
  assert.deepEqual(lost(close("2027-01-12", "2027-01-14", "2027-01-15", "2027-01-18", "2027-01-19")), ["2027-01-14", "2027-01-19"]); // intervalo: passados, cancelados e entregues não contam
  assert.deepEqual(lost({ ...before, rules: { ...rules, weekdays: [1, 2, 3, 5] } }), ["2027-01-14", "2027-01-21"]); // sem quintas
  assert.deepEqual(lost({ ...before, exceptions: [] }), ["2027-01-23"]); // dia extra removido
  assert.deepEqual(lost({ ...before, rules: { ...before.rules, dailyCapacity: 1 } }), []); // cheio não é fechado
  assert.deepEqual(daysLosingDelivery(close("2027-01-14"), { ...close("2027-01-14"), rules: { ...rules, weekdays: [] } }, orders, today), ["2027-01-19", "2027-01-21"]); // já estava fechado
});

test("rota: posições gravadas, pedidos sem posição e zonas novas", () => {
  const zones = [{ id: 1, name: "Lisboa" }, { id: 2, name: "Sintra" }, { id: 3, name: "Alverca" }];
  const stop = (id: number, zoneId: number, routePosition: number | null = null) => ({ id, zoneId, zoneName: `Zona ${zoneId}`, routePosition });
  const view = (orders: ReturnType<typeof stop>[]) => routeGroups(orders, zones).map((g) => [g.name, g.orders.map((o) => o.id)]);
  assert.deepEqual(view([stop(3, 2), stop(2, 1), stop(1, 2), stop(4, 9)]), [["Lisboa", [2]], ["Sintra", [1, 3]], ["Zona 9", [4]]]);
  assert.deepEqual(view([stop(1, 1, 3), stop(2, 1, 2), stop(3, 2, 1), stop(4, 1), stop(5, 3), stop(6, 2)]), [["Sintra", [3, 6]], ["Lisboa", [2, 1, 4]], ["Alverca", [5]]]);
  assert.deepEqual(view([]), []);
});

test("resumo dos itens, mapa e lembrete", () => {
  const count = (...items: ["semanal" | "propria" | "poke", number][]) => itemsCount(items.map(([kind, quantity]) => ({ kind, quantity })));
  assert.deepEqual([count(["semanal", 9], ["propria", 1]), count(["semanal", 1], ["poke", 1]), count(["semanal", 10], ["poke", 2]), count(["poke", 3]), count(["poke", 1])],
    ["10 marmitas", "1 marmita + 1 outro", "10 marmitas + 2 outros", "3 itens", "1 item"]);
  const item = (kind: "semanal" | "propria" | "poke" | "simples", quantity: number, sizeName: string | null = null, categoryName = "X") => ({ kind, quantity, sizeName, categoryName });
  assert.equal(itemsSummary([item("semanal", 3, "M"), item("propria", 2, "M"), item("semanal", 1, "L"), item("poke", 1), item("simples", 1, null, "Sopas"), item("simples", 2, null, "Sobremesas"), item("simples", 1, null, "Snacks doces")]),
    "5 marmitas M, 1 marmita L, 1 poke, 1 sopa, 2 sobremesas, 1 snacks doces");
  assert.equal(new URL(mapUrl("Rua A & B, 3 #2", "Sintra")).searchParams.get("query"), "Rua A & B, 3 #2, Sintra, Portugal");

  assert.equal(templateError("reminder", "Olá {nome}! Chega {quando}."), null);
  assert.match(templateError("order", "{numero} {link} {quando}")!, /não existe/);
  const text = fillTemplate("Olá {nome}! Pão & sopa #1 chegam {quando}? 100% + à porta", { nome: "Conceição", quando: "amanhã" });
  assert.equal(new URL(whatsappUrl("+351911832176", text)).searchParams.get("text"), "Olá Conceição! Pão & sopa #1 chegam amanhã? 100% + à porta");
});

test("escolher a entrega: feriado, dia extra, pedidos fora dos dias de entrega e a que abre por omissão", () => {
  const today = "2027-01-04"; // segunda-feira
  const plan = { rules: { ...rules, weekdays: [1, 3] }, exceptions: [{ date: "2027-01-06", closed: true, capacity: null }, { date: "2027-01-09", closed: false, capacity: 5 }] };
  const order = (date: string, status: OrderStatus, meals = 2) => ({ date, status, meals });
  const orders = [order("2027-01-04", "entregue"), order("2027-01-08", "criado", 3), order("2027-01-08", "entregue"), order("2027-01-01", "confirmado")];
  const list = deliveryList(plan, orders, today);
  assert.deepEqual(list.map((d) => d.date.slice(5)), ["01-04", "01-08", "01-09", "01-11", "01-13", "01-18", "01-20"]);
  assert.deepEqual(list[1], { date: "2027-01-08", orders: 1, unconfirmed: 1, waiting: 1, meals: 2, delivers: false });
  assert.equal(nextDelivery(list, today), "2027-01-08"); // hoje já está tudo entregue
  assert.equal(nextDelivery(deliveryList(plan, [...orders, order(today, "confirmado")], today), today), today);
  assert.equal(nextDelivery(deliveryList(plan, [], today), today), "2027-01-09"); // hoje sem pedidos

  assert.deepEqual(deliveryList(plan, orders, today, "2027-01-01")[0], { date: "2027-01-01", orders: 1, unconfirmed: 0, waiting: 1, meals: 2, delivers: false });
  for (const none of [null, { ...plan, rules: { ...rules, weekdays: [] }, exceptions: [] }]) {
    assert.deepEqual(deliveryList(none, [], today), []);
    assert.equal(nextDelivery([], today), today);
  }
});

test("textos dos dias", () => {
  assert.deepEqual(["2027-01-04", "2027-01-05", "2027-01-06", "2028-01-05"].map((d) => shortDay(d, "2027-01-04")), ["Hoje, segunda, 4 jan", "Amanhã, terça, 5 jan", "Quarta, 6 jan", "Quarta, 5 jan 2028"]);
  assert.deepEqual([[1, 3], [2], [1, 3, 5], []].map(weekdaysText), ["Segunda e quarta", "Terça", "Segunda, quarta e sexta", ""]);
  assert.deepEqual(["2027-01-05", "2027-02-30", "0002-01-05", null, ["2027-01-05"]].map(isDay), [true, false, false, false, false]);
});
