import assert from "node:assert/strict";
import test from "node:test";
import { legacyExists, parsePrices, readLegacy } from "../../scripts/legacy.ts";
import { answerDiet, mediaError, nextCode, safeDiets, uniqueSlug } from "./catalog.ts";
import { lisbonNow } from "./dates.ts";
import { parseEuro } from "./format.ts";
import { cleanDishes, dishKey, menuDayWarning, menuLabel, menuState, parseWeekKey, proposeWeek, weekChoices, weekKey, weekLabel, weekPeriod } from "./menu.ts";
import { templateError } from "./messages.ts";
import { flattenTexts, replaceTexts } from "./texts.ts";
import { tierInfo } from "./tiers.ts";

test("semanas: datas e semana proposta", () => {
  assert.equal(weekLabel({ year: 2026, week: 53 }), "Semana 53 · 28 dez 2026 a 3 jan 2027");
  assert.equal(weekLabel({ year: 2026, week: 33 }), "Semana 33 · 10 a 16 ago 2026");
  assert.equal(weekLabel({ year: 2026, week: 36 }), "Semana 36 · 31 ago a 6 set 2026");
  assert.deepEqual(weekChoices("2026-12-29").slice(0, 3).map(weekKey), ["2026-53", "2027-01", "2027-02"]);
  assert.equal(weekChoices("2026-12-29").length, 9);

  const propose = (instant: string, taken: string[]) => weekKey(proposeWeek(lisbonNow(new Date(instant)).date, taken));
  assert.equal(propose("2026-07-05T22:59:00Z", []), "2026-27"); // domingo, 23:59 em Lisboa
  assert.equal(propose("2026-07-05T23:00:00Z", []), "2026-28"); // segunda, 00:00 em Lisboa
  assert.equal(propose("2026-12-29T12:00:00Z", ["2026-52"]), "2026-53");
  assert.equal(propose("2026-12-29T12:00:00Z", ["2026-53"]), "2027-01");
  assert.equal(propose("2026-12-29T12:00:00Z", ["2026-53", "2027-01", "2027-03"]), "2027-02"); // com falha
  assert.deepEqual(["2026-53", "2027-53", "2026-00", "2026-1", "x"].map((k) => !!parseWeekKey(k)), [true, false, false, false, false]);
});

test("estado do menu: troca à meia-noite de Lisboa, no inverno e no verão", () => {
  const week53 = { status: "publicado" as const, year: 2026, week: 53, ...weekPeriod({ year: 2026, week: 53 }) };
  assert.deepEqual([week53.startsOn, week53.endsOn], ["2026-12-28", "2027-01-03"]);
  const at = (menu: typeof week53, instant: string) => menuState(menu, lisbonNow(new Date(instant)).date);
  // Inverno: Lisboa = UTC
  assert.equal(at(week53, "2026-12-27T23:59:59Z"), "agendado");
  assert.equal(at(week53, "2026-12-28T00:00:00Z"), "no-site");
  assert.equal(at(week53, "2027-01-03T23:59:59Z"), "no-site");
  assert.equal(at(week53, "2027-01-04T00:00:00Z"), "terminado");
  // Verão: Lisboa = UTC+1, a meia-noite chega às 23:00 UTC
  const summer = { ...week53, startsOn: "2027-07-05", endsOn: "2027-07-11" };
  assert.equal(at(summer, "2027-07-04T22:59:59Z"), "agendado");
  assert.equal(at(summer, "2027-07-04T23:00:00Z"), "no-site");
  assert.equal(at(summer, "2027-07-11T22:59:59Z"), "no-site");
  assert.equal(at(summer, "2027-07-11T23:00:00Z"), "terminado");
  // No domingo em que a hora muda
  const change = { ...week53, startsOn: "2027-03-28", endsOn: "2027-03-28" };
  assert.deepEqual(["2027-03-27T23:59:59Z", "2027-03-28T00:00:00Z", "2027-03-28T22:59:59Z", "2027-03-28T23:00:00Z"].map((i) => at(change, i)), ["agendado", "no-site", "no-site", "terminado"]);

  assert.equal(menuState({ ...week53, status: "rascunho" }, "2026-12-30"), "rascunho");
  assert.equal(menuLabel({ ...week53, startsOn: "2026-12-26" }), "Semana 53 · 26 dez 2026 a 3 jan 2027");
  assert.equal(menuDayWarning("2027-01-03", [week53]), null);
  assert.match(menuDayWarning("2027-01-04", [week53])!, /Semana 53/);
});

test("colar lista de pratos", () => {
  assert.deepEqual(cleanDishes(`
1. Arroz,feijão  e   carne
2) 'puré de batata, Couve mineira',
 • Fusili com atum
- "2 ovos com arroz",
3 - Baião de 2, Picadinho

10.Penne , Frango
Queijo 1,5 kg
Esparguete com 30% menos sal
`), ["Arroz, feijão e carne", "Puré de batata, Couve mineira", "Fusili com atum", "2 ovos com arroz", "Baião de 2, Picadinho", "Penne, Frango", "Queijo 1,5 kg", "Esparguete com 30% menos sal"]);
  assert.deepEqual(cleanDishes("Baião de 2, Picadinho à brasileira"), ["Baião de 2, Picadinho à brasileira"]);
  assert.equal(dishKey("Purê de batata doce,Cenouras"), dishKey("Purê de Batata Doce, cenouras"));
  assert.notEqual(dishKey("Arroz com atum"), dishKey("Arroz com ovo"));
});

test("preços: leitura, poupança e avisos", () => {
  assert.deepEqual(["7,6", "7.60", "7,60 €", "abc", "-7,60"].map(parseEuro), [760, 760, 760, null, null]);
  const tier = (quantity: number, priceCents: number, active = true) => ({ quantity, priceCents, active });
  const [, five, ten] = tierInfo([tier(1, 760), tier(5, 3800, false), tier(10, 7400)]);
  assert.deepEqual([five.unitCents, five.savingCents, five.warning], [760, 0, null]);
  assert.deepEqual([ten.unitCents, ten.savingCents, ten.savingPercent, ten.warning], [740, 200, 3, null]);

  const warnings = (tiers: Parameters<typeof tierInfo>[0]) => tierInfo(tiers).map((t) => t.warning?.replaceAll("\u00a0", " ") ?? null);
  assert.deepEqual(warnings([tier(1, 760), tier(5, 3700), tier(10, 7800)]), [null, null, "10 unidades saem a 7,80 € cada, mais caro do que comprar 5 (7,40 €)."]);
  assert.deepEqual(warnings([tier(1, 760), tier(5, 3000, false), tier(10, 7600)]), [null, null, null]); // desligado não conta; igual não avisa
});

test("os preços atuais não geram avisos", { skip: !legacyExists("data/precos.js") }, () => {
  const tiers = parsePrices(readLegacy("data/precos.js"));
  for (const key of new Set(tiers.map((t) => `${t.group}${t.size}`))) {
    const table = tiers.filter((t) => `${t.group}${t.size}` === key).map((t) => ({ quantity: t.quantity, priceCents: Math.round(t.price * 100), active: t.active }));
    assert.deepEqual(tierInfo(table).filter((t) => t.warning), []);
  }
});

test("modelos de mensagem", () => {
  assert.equal(templateError("order", "*Olá* {numero}\n{link}"), null);
  assert.equal(templateError("order", "{numero} {link} {itens} {dia} {zona}"), null);
  assert.match(templateError("reminder", "{itens}")!, /não existe/);
  assert.equal(templateError("reminder", "Olá {nmoe}"), "{nmoe} não existe. Querias dizer {nome}?");
  assert.equal(templateError("reminder", "Olá {número}"), "{número} não existe. Querias dizer {numero}?");
  assert.match(templateError("reminder", "Olá {abcdefgh}")!, /Podes usar/);
  assert.equal(templateError("order", "Olá {numero}"), "Falta {link} nesta mensagem.");
  assert.match(templateError("reminder", "Olá {nome")!, /chaveta/);
  assert.ok(templateError("reminder", " "));
});

test("catálogo: códigos, dietas e endereços", () => {
  assert.equal(nextCode("B", ["B1", "B33", "B4", null, "A90"]), "B34");
  assert.equal(nextCode("P", []), "P1");
  assert.equal(uniqueSlug("Snacks & Cª", ["snacks-ca"]).startsWith("snacks-c"), true);
  assert.equal(uniqueSlug("Pão", ["pao", "pao-2"]), "pao-3");

  assert.deepEqual(safeDiets({ violates: ["ovo"], unreviewed: ["sesamo"] }).violates, ["ovo", "sesamo"]);
  assert.equal(safeDiets({ violates: null, unreviewed: [] }).violates, null);
  const all = ["ovo", "soja", "sesamo"];
  assert.deepEqual(answerDiet({ violates: null, unreviewed: [] }, "sesamo", true, all), { violates: [], unreviewed: ["ovo", "soja"] });
  assert.deepEqual(answerDiet({ violates: ["ovo"], unreviewed: ["sesamo"] }, "sesamo", false, all), { violates: ["ovo", "sesamo"], unreviewed: [] });

  assert.equal(mediaError("/images/galeria/04.jpg"), null);
  assert.equal(mediaError("https://exemplo.pt/a.jpg"), null);
  assert.match(mediaError("https://www.instagram.com/p/abc/")!, /Instagram/);
  for (const bad of ["", "http://exemplo.pt/a.jpg", "/images/../x", "javascript:alert(1)", "/outra/a.jpg"]) assert.ok(mediaError(bad), bad);
});

test("textos do site", () => {
  const site = { title: "A", steps: [{ title: "B", n: 1 }], on: true };
  assert.deepEqual(flattenTexts(site), { title: "A", "steps.0.title": "B" });
  assert.deepEqual(replaceTexts(site, { "steps.0.title": "C", "steps.0.n": "x", novo: "y" }), { title: "A", steps: [{ title: "C", n: 1 }], on: true });
});
