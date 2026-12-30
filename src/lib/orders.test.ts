import assert from "node:assert/strict";
import test from "node:test";
import { kitchenTotals, type KitchenOrder } from "./kitchen.ts";
import { dayWarning, orderAmounts, timeAgo } from "./orders.ts";
import type { PriceGroup } from "./pricing.ts";

const weekM: PriceGroup = { categoryId: 1, sizeId: 1, kind: "semanal", label: "Menu da semana M", tiers: [{ quantity: 1, priceCents: 760 }, { quantity: 10, priceCents: 7400 }] };
const line = (id: number | null, quantity: number, unitPriceCents = 760) => ({ id, categoryId: 1, sizeId: 1, quantity, unitPriceCents });

test("total = itens − pacotes − desconto manual + taxa, com os extras fora do pacote", () => {
  const a = orderAmounts({ lines: [line(null, 8), line(null, 4, 960)], groups: [weekM], feeCents: 400, manualDiscountCents: 500 });
  assert.equal(a.subtotalCents, 8 * 760 + 4 * 960);
  assert.equal(a.packDiscountCents, 200);
  assert.equal(a.totalCents, a.subtotalCents - 200 - 500 + 400);
  assert.deepEqual(a.packs, [{ label: "Menu da semana M", packs: [10], quantity: 12, savingCents: 200 }]);
});

test("o desconto manual fica entre zero e o valor dos itens, e o total nunca é negativo", () => {
  const amounts = (manualDiscountCents: number) => orderAmounts({ lines: [line(null, 10)], groups: [weekM], feeCents: 400, manualDiscountCents });
  assert.equal(amounts(0).maxManualCents, 7400);
  assert.equal(amounts(7400).totalCents, 400);
  assert.equal(amounts(99999).totalCents, 400);
  assert.equal(amounts(-1).totalCents, 7800);
});

test("o desconto de pacotes gravado só se recalcula quando mudam itens ou quantidades", () => {
  const packs = [{ label: "Antigo", packs: [10], quantity: 10, savingCents: 350 }];
  const saved = { lines: [{ id: 5, quantity: 10 }], packDiscountCents: 350, packs };
  const amounts = (lines: ReturnType<typeof line>[]) => orderAmounts({ lines, groups: [weekM], feeCents: 0, manualDiscountCents: 0, saved });
  assert.deepEqual([amounts([line(5, 10, 700)]).packDiscountCents, amounts([line(5, 10, 700)]).packs], [350, packs]);
  assert.equal(amounts([line(5, 11, 700)]).packDiscountCents, 200);
  assert.equal(amounts([line(5, 10, 700), line(null, 1)]).packDiscountCents, 200);
  assert.equal(amounts([line(5, 9, 700)]).packDiscountCents, 0);
  // Tabelas novas maiores do que o preço antigo dos itens: o desconto não passa do subtotal.
  assert.equal(amounts([line(5, 20, 10)]).totalCents, 0);
});

test("avisos do dia de entrega, sem contar o próprio pedido", () => {
  const day = (date: string, booked: number, capacity: number, reason: "antecedencia" | "fechado" | "cheio" | null) => ({ date, booked, capacity, reason, available: reason === null });
  const days = [day("2026-12-29", 1, 2, "antecedencia"), day("2026-12-30", 2, 2, "cheio"), day("2026-12-31", 0, 0, "fechado"), day("2027-01-01", 1, 2, null)];
  assert.match(dayWarning("2026-12-28", days, null)!, /já passou/);
  assert.match(dayWarning("2026-12-29", days, null)!, /antecedência/);
  assert.match(dayWarning("2026-12-30", days, null)!, /2 de 2/);
  assert.match(dayWarning("2026-12-31", days, null)!, /Não há entregas/);
  assert.match(dayWarning("2027-02-01", days, null)!, /ainda não está aberto/);
  for (const own of ["2026-12-28", "2026-12-29", "2026-12-30", "2027-01-01"]) assert.equal(dayWarning(own, days, own), null);
});

test("há quanto tempo", () => {
  const now = new Date("2026-12-29T12:00:00Z");
  assert.equal(timeAgo(new Date("2026-12-29T11:59:40Z"), now), "agora mesmo");
  assert.equal(timeAgo(new Date("2026-12-29T09:00:00Z"), now), "há 3 horas");
  assert.equal(timeAgo(new Date("2026-12-17T09:00:00Z"), now), "há 12 dias");
});

test("cozinha: totais calculados à mão", () => {
  const c = (id: number, name: string) => ({ ingredientId: id, pokeOptionId: null, name, part: "Ingredientes" });
  const p = (id: number, name: string, part: string) => ({ ingredientId: null, pokeOptionId: id, name, part });
  const [arroz, brocolos, frango] = [c(1, "Arroz"), c(2, "Brócolos"), c(3, "Frango")];
  const own = (sizeName: string, quantity: number, components: ReturnType<typeof c>[]) =>
    ({ kind: "propria" as const, categoryId: 2, categoryName: "Personalizado", sizeName, name: "Marmita personalizada", description: components.map((x) => x.name).join(" + "), quantity, components });
  const dish = (name: string, sizeName: string, quantity: number) =>
    ({ kind: "semanal" as const, categoryId: 1, categoryName: "Menu", sizeName, name, description: null, quantity, components: [] });
  const poke = (quantity: number, ingredients: ReturnType<typeof p>[]) =>
    ({ kind: "poke" as const, categoryId: 3, categoryName: "Pokes", sizeName: null, name: "Poke de Atum", description: "Base: Arroz", quantity, components: [p(1, "Atum", "Tipos"), p(5, "Arroz", "Bases"), ...ingredients] });
  const [manga, milho] = [p(7, "Manga", "Ingredientes"), p(8, "Milho", "Ingredientes")];
  const order = (id: number, status: KitchenOrder["status"], items: KitchenOrder["items"], notes: string | null = null): KitchenOrder => ({ id, reference: `R${id}`, status, notes, internalNotes: null, items });

  const totals = kitchenTotals([
    order(1, "recebido", [dish("Bacalhau", "M", 5), dish("Bacalhau", "L", 2), own("M", 3, [arroz, brocolos, frango])], "Alergia a amendoim"),
    order(2, "aprovado", [own("M", 2, [frango, arroz, brocolos]), own("L", 1, [arroz, frango, frango]), poke(2, [manga, milho])]),
    order(3, "entregue", [dish("Bacalhau", "M", 1), poke(1, [milho, manga]), { ...dish("Sopa", "M", 4), kind: "simples", categoryId: 5, categoryName: "Sopas", sizeName: null }]),
    order(4, "arquivado", [dish("Bacalhau", "M", 100), poke(100, [manga])], "não conta"),
  ]);

  assert.equal(totals.orders, 3);
  assert.deepEqual(totals.meals, { name: "Marmitas", detail: null, total: 14, bySize: { M: 11, L: 3 } });
  assert.deepEqual(totals.weekly, [{ name: "Bacalhau", detail: null, total: 8, bySize: { M: 6, L: 2 } }]);
  assert.deepEqual(totals.custom.map((r) => [r.name, r.total, r.bySize]), [["Arroz + Brócolos + Frango", 5, { M: 5 }], ["Arroz + Frango + Frango", 1, { L: 1 }]]);
  assert.deepEqual(totals.ingredients.map((r) => [r.name, r.total, r.bySize]), [["Arroz", 6, { M: 5, L: 1 }], ["Brócolos", 5, { M: 5 }], ["Frango", 7, { M: 5, L: 2 }]]);
  assert.equal(totals.pokeCount, 3);
  assert.deepEqual(totals.pokes.map((r) => r.total), [3]);
  assert.deepEqual(totals.pokeParts.map((x) => [x.name, x.rows.map((r) => [r.name, r.total])]), [["Tipos", [["Atum", 3]]], ["Bases", [["Arroz", 3]]], ["Ingredientes", [["Manga", 3], ["Milho", 3]]]]);
  assert.deepEqual(totals.others.map((x) => [x.name, x.total]), [["Sopas", 4]]);
  assert.deepEqual(totals.notes.map((n) => n.id), [1]);
});
