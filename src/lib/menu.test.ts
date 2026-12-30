/* Quando cada menu está no site e quando se consegue encomendar. */
import assert from "node:assert/strict";
import test from "node:test";
import { datesText, fromLisbonInput, lisbonInstant, toLisbonInput } from "./dates.ts";
import { deliveryDays, type DeliveryPlan } from "./delivery.ts";
import { menuDaysText, openDays } from "./cart.ts";
import { activeMenu, changeDates, gapText, menuState, menuWarnings, orderGaps, proposedOrdersFrom, type MenuTimes } from "./menu.ts";

const plan: DeliveryPlan = { rules: { weekdays: [1, 2, 3, 4, 5], dailyCapacity: 20, minDays: 1, cutoffTime: "18:00", horizonDays: 21 }, exceptions: [] };
const closed = (...dates: string[]): DeliveryPlan => ({ ...plan, exceptions: dates.map((date) => ({ date, closed: true, capacity: null })) });
const at = (value: string) => fromLisbonInput(value)!;
const menu = (id: number, startsOn: string, endsOn: string, p = plan, status: MenuTimes["status"] = "publicado"): MenuTimes =>
  ({ id, status, startsOn, endsOn, ordersFrom: at(proposedOrdersFrom(p, startsOn)) });

const [a, b] = [menu(1, "2026-12-28", "2027-01-03"), menu(2, "2027-01-04", "2027-01-10")];
const shown = (menus: MenuTimes[], when: string | Date) => activeMenu(menus, typeof when === "string" ? at(when) : when)?.id ?? null;
/* Há algum dia para encomendar pratos da semana nesse instante? */
const canOrder = (menus: MenuTimes[], when: string, p = plan) =>
  openDays(deliveryDays({ ...p, booked: {}, now: at(when) }), true, activeMenu(menus, at(when))).length > 0;

test("troca na quinta às 18:00 e nunca fica um momento sem se poder encomendar", () => {
  assert.equal(proposedOrdersFrom(plan, "2027-01-04"), "2026-12-31T18:00");
  assert.equal(shown([a, b], new Date("2026-12-31T17:59:59.999Z")), 1);
  assert.equal(shown([a, b], new Date("2026-12-31T18:00:00Z")), 2);
  for (const when of ["2026-12-31T17:59", "2026-12-31T18:00", "2027-01-01T12:00", "2027-01-03T23:59", "2027-01-04T00:00", "2027-01-04T10:00"]) {
    assert.equal(shown([b, a], when), when < "2026-12-31T18:00" ? 1 : 2, when);
    assert.equal(canOrder([a, b], when), true, when);
  }
  assert.deepEqual(orderGaps([a, b], plan, at("2026-12-30T10:00")), []);
  // Acaba à meia-noite de Lisboa, mesmo sem outro a seguir.
  assert.deepEqual([shown([b], "2027-01-10T23:59"), shown([b], "2027-01-11T00:00")], [2, null]);
});

test("mudança da hora: abre às 18:00 de Lisboa, no inverno, no verão e na semana em que muda", () => {
  for (const [startsOn, instant] of [["2027-03-29", "2027-03-25T18:00:00Z"], ["2027-04-05", "2027-04-01T17:00:00Z"], ["2027-10-25", "2027-10-21T17:00:00Z"], ["2027-11-01", "2027-10-28T17:00:00Z"], ["2027-11-08", "2027-11-04T18:00:00Z"]])
    assert.equal(at(proposedOrdersFrom(plan, startsOn)).toISOString(), instant.replace("Z", ".000Z"), startsOn);
  const daily = { ...plan, rules: { ...plan.rules, weekdays: [1, 2, 3, 4, 5, 6, 7] } };
  assert.equal(at(proposedOrdersFrom(daily, "2027-03-30")).toISOString(), "2027-03-28T17:00:00.000Z"); // o próprio domingo da mudança
  assert.equal(lisbonInstant("2027-10-31", "01:30").toISOString(), "2027-10-31T00:30:00.000Z"); // repete-se: a primeira
  assert.equal(toLisbonInput(lisbonInstant("2027-03-28", "01:30")), "2027-03-28T02:30"); // não existe: a seguinte
  assert.deepEqual(["2027-02-30T10:00", "2027-01-01T24:00", "2027-01-01", "", "0027-01-01T10:00"].map(fromLisbonInput), [null, null, null, null, null]);
});

test("sexta fechada: abre um dia antes; se fechar depois, avisa do período sem encomendas", () => {
  const friday = closed("2027-01-01");
  assert.equal(proposedOrdersFrom(friday, "2027-01-04"), "2026-12-30T18:00");
  assert.equal(canOrder([a, menu(2, "2027-01-04", "2027-01-10", friday)], "2026-12-30T18:00", friday), true);
  // Menu gravado antes de se fechar a sexta: quarta às 18:00 já não dá para quinta.
  assert.equal(canOrder([a, b], "2026-12-30T18:00", friday), false);
  const now = at("2026-12-29T10:00");
  const gaps = orderGaps([a, b], friday, now);
  assert.deepEqual(gaps, [{ from: at("2026-12-30T18:00"), to: at("2026-12-31T18:00"), before: 2 }]);
  assert.equal(gapText(gaps[0], now), "De quarta-feira, 30 de dezembro, às 18:00, até quinta-feira, 31 de dezembro, às 18:00, ninguém consegue encomendar pratos da semana.");
  assert.equal(menuWarnings(b, [a, b], friday, now).length, 1);
  assert.match(gapText(orderGaps([a, b], friday, at("2026-12-31T10:00"))[0], at("2026-12-31T10:00")), /^Até quinta-feira/);
});

test("período sem menu e menu seguinte por publicar", () => {
  const late = menu(3, "2027-01-18", "2027-01-24"); // falta a semana de 11
  assert.deepEqual(orderGaps([a, b, late], plan, at("2026-12-30T10:00")), [{ from: at("2027-01-07T18:00"), to: at("2027-01-14T18:00"), before: 3 }]);
  assert.deepEqual([shown([b, late], "2027-01-12T10:00"), canOrder([b, late], "2027-01-08T10:00")], [null, false]);

  const draft = { ...b, status: "rascunho" as const };
  assert.equal(shown([a, draft], "2027-01-01T10:00"), 1);
  assert.equal(canOrder([a, draft], "2027-01-01T10:00"), false);
  assert.match(menuState(a, [a, draft], plan, at("2027-01-01T10:00")).text, /já não há dias/);
  assert.equal(shown([a, draft], "2027-01-04T10:00"), null);
});

test("estados do menu", () => {
  const state = (m: MenuTimes, when: string, menus = [a, b]) => menuState(m, menus, plan, at(when)).state;
  assert.deepEqual(["2026-12-24T17:59", "2026-12-24T18:00", "2026-12-31T17:59", "2026-12-31T18:00", "2027-01-01T20:00", "2027-01-02T00:00", "2027-01-04T00:00"].map((w) => state(a, w)),
    ["agendado", "no-site", "no-site", "em-entrega", "em-entrega", "terminado", "terminado"]);
  assert.match(menuState(a, [a, b], plan, at("2027-01-01T10:00")).text, /^Em entrega, já não aceita encomendas\./);
  assert.equal(menuState(a, [a, b], plan, at("2026-12-30T10:00")).text, "Está no site e aceita encomendas até quinta-feira, 31 de dezembro, às 18:00.");
  assert.equal(state(b, "2026-12-31T17:59"), "agendado");
  assert.equal(state({ ...a, status: "rascunho" }, "2026-12-30T10:00"), "rascunho");
  // Avisos do próprio menu: abre depois do último prazo; sem nenhuma entrega.
  const tooLate = { ...b, ordersFrom: at("2027-01-07T18:00") };
  assert.match(menuWarnings(tooLate, [a, tooLate], plan, at("2026-12-30T10:00"))[0], /ninguém vai conseguir/);
  const weekend = menu(4, "2027-01-09", "2027-01-10");
  assert.match(menuWarnings(weekend, [weekend], plan, at("2026-12-30T10:00"))[0], /Não há entregas/);
});

test("a hora das encomendas acompanha as datas até alguém mexer nela", () => {
  const dates = { startsOn: "2027-01-04", endsOn: "2027-01-10", ordersFrom: "2026-12-31T18:00", ordersFromEdited: false };
  assert.equal(changeDates(dates, { startsOn: "2027-01-11" }, plan).ordersFrom, "2027-01-07T18:00");
  assert.equal(changeDates(dates, { startsOn: "" }, plan).ordersFrom, dates.ordersFrom);
  assert.equal(changeDates(dates, { endsOn: "2027-01-08" }, closed("2027-01-01")).ordersFrom, dates.ordersFrom); // só segue o primeiro dia
  const edited = changeDates(dates, { ordersFrom: "2026-12-30T09:00" }, plan);
  assert.equal(changeDates(edited, { startsOn: "2027-01-11" }, plan).ordersFrom, "2026-12-30T09:00");
});

test("na loja só aparecem dias com entregas", () => {
  const text = (when: string, p = plan, m = b) => menuDaysText(deliveryDays({ ...p, booked: {}, now: at(when) }), m);
  assert.equal(text("2027-01-01T10:00"), "Entregas de segunda, 4 a sexta, 8 de janeiro");
  assert.equal(text("2027-01-04T10:00"), "Entregas até sexta-feira, 8 de janeiro");
  assert.equal(text("2027-01-01T10:00", closed("2027-01-06")), "Entregas de segunda, 4 a terça, 5 e de quinta, 7 a sexta, 8 de janeiro");
  assert.equal(text("2027-01-09T10:00"), null);
  assert.equal(datesText(["2027-01-29", "2027-02-01", "2027-02-06"]), "na sexta, 29 de janeiro; na segunda, 1 e no sábado, 6 de fevereiro");
  assert.equal(datesText(["2026-12-31", "2027-01-01"]), "de quinta, 31 de dezembro a sexta, 1 de janeiro");
});
