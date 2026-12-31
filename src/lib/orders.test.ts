import assert from "node:assert/strict";
import test from "node:test";
import { kitchenTotals, productionLines, type KitchenOrder } from "./kitchen.ts";
import { approvalDays, approvalWarning, dayWarning, missedDiscount, orderAmounts, orderSteps, placesText, timeAgo, type HistoryEntry, type OrderStatus } from "./orders.ts";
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

test("desconto do cliente, dos pacotes e manual somam-se, e nenhum passa do que sobra", () => {
  const amounts = (percent: number, manualDiscountCents: number) =>
    orderAmounts({ lines: [{ ...line(null, 10), customerDiscountCents: 760 - Math.round(7.6 * (100 - percent)) }], groups: [weekM], discountPercent: percent, feeCents: 400, manualDiscountCents });
  const a = amounts(10, 500);
  assert.deepEqual([a.subtotalCents, a.customerDiscountCents, a.packDiscountCents, a.manualDiscountCents, a.maxManualCents, a.totalCents], [7600, 760, 180, 500, 6660, 6560]);
  assert.deepEqual([amounts(10, 99999).totalCents, amounts(100, 500).totalCents, amounts(100, 500).manualDiscountCents], [400, 400, 0]);
});

test("avisa do desconto só num pedido por aprovar, por confirmar e sem desconto", () => {
  const order = { status: "criado" as const, phoneVerified: false, discountPercent: 10, amounts: { customerDiscountPercent: 0 } };
  assert.deepEqual([order, { ...order, status: "recebido" as const }, { ...order, status: "aprovado" as const }, { ...order, phoneVerified: true }, { ...order, phoneVerified: null }, { ...order, amounts: { customerDiscountPercent: 10 } }, { ...order, discountPercent: 0 }].map(missedDiscount), [10, 10, 0, 0, 0, 0, 0]);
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

test("aprovar: dias a escolher, sem contar o próprio pedido", () => {
  const day = (date: string, booked: number, capacity: number) => ({ date, booked, capacity, reason: null, available: true });
  const days = [day("2027-01-04", 20, 20), day("2027-01-05", 0, 0), day("2027-01-06", 19, 20), day("2027-01-11", 12, 20), day("2027-01-13", 0, 20), day("2027-01-18", 0, 20), day("2027-01-20", 0, 20)];
  const shown = (own: string) => approvalDays(days, own).map((d) => [d.date.slice(5), d.own, placesText(d)]);
  assert.deepEqual(shown("2027-01-04"), [["01-04", true, "1 lugar livre"], ["01-06", false, "1 lugar livre"], ["01-11", false, "8 lugares livres"], ["01-13", false, "20 lugares livres"], ["01-18", false, "20 lugares livres"]]);
  assert.deepEqual(shown("2027-01-05").slice(0, 2), [["01-05", true, "Sem entregas"], ["01-04", false, "Cheio, 20 de 20"]]);
  assert.deepEqual(shown("2026-12-28")[0], ["12-28", true, null]);
  assert.equal(approvalWarning("2026-12-28", days, "2026-12-28"), "Este dia já passou.");
  assert.equal(approvalWarning("2027-01-04", days, "2027-01-04"), null);
  assert.match(approvalWarning("2027-01-04", days, "2027-01-06")!, /20 de 20/);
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

test("para produzir: confirmados e por confirmar na mesma linha, sem os arquivados", () => {
  const rice = { ingredientId: 1, pokeOptionId: null, name: "Arroz", part: "Ingredientes" };
  const own = (sizeName: string, quantity: number) => ({ kind: "propria" as const, categoryId: 2, categoryName: "Personalizado", sizeName, name: "Marmita", description: "Arroz", quantity, components: [rice] });
  const soup = (name: string, quantity: number) => ({ kind: "simples" as const, categoryId: 5, categoryName: "Sopas", sizeName: null, name, description: null, quantity, components: [] });
  const order = (id: number, status: KitchenOrder["status"], items: KitchenOrder["items"]): KitchenOrder => ({ id, reference: `R${id}`, status, notes: null, internalNotes: null, items });
  assert.deepEqual(productionLines([
    order(1, "aprovado", [own("M", 10)]), order(2, "entregue", [own("L", 8)]), order(3, "criado", [own("M", 1), soup("Legumes", 2)]), order(4, "recebido", [own("L", 3)]), order(5, "arquivado", [own("M", 99), soup("Nabo", 1)]),
  ]), {
    confirmed: 2, waiting: 2, groups: [
      { name: "Ingredientes das marmitas", lines: [{ name: "Arroz", confirmed: 18, bySize: { M: 10, L: 8 }, waiting: 4 }] },
      { name: "Sopas", lines: [{ name: "Legumes", confirmed: 0, bySize: {}, waiting: 2 }] },
    ],
  });
});

/* Cada mudança acontece um minuto depois da anterior; o histórico vem do mais recente para o mais antigo. */
const historyOf = (...changes: [OrderStatus | null, OrderStatus, string | null][]): HistoryEntry[] =>
  changes.map(([from, to, by], i) => ({ from, to, by, at: new Date(Date.UTC(2027, 0, 4, 10, i)) })).reverse();
/* 'concluida 0 Loja': o estado da etapa, o minuto e quem. */
const stepsText = (status: OrderStatus, history: HistoryEntry[]) =>
  orderSteps(status, history).map((s) => [s.state, s.at?.getUTCMinutes(), s.at && (s.by ?? "Loja")].filter((x) => x != null).join(" "));

test("etapas: caminho normal", () => {
  const all = historyOf([null, "criado", null], ["criado", "recebido", "Ana"], ["recebido", "aprovado", "Rui"], ["aprovado", "em_preparacao", "Ana"], ["em_preparacao", "entregue", "Rui"]);
  assert.deepEqual(stepsText("criado", all.slice(4)), ["atual 0 Loja", "por_fazer", "por_fazer", "por_fazer", "por_fazer"]);
  assert.deepEqual(stepsText("aprovado", all.slice(2)), ["concluida 0 Loja", "concluida 1 Ana", "atual 2 Rui", "por_fazer", "por_fazer"]);
  assert.deepEqual(stepsText("entregue", all), ["concluida 0 Loja", "concluida 1 Ana", "concluida 2 Rui", "concluida 3 Ana", "atual 4 Rui"]);
});

test("etapas: as saltadas não têm data", () => {
  assert.deepEqual(stepsText("em_preparacao", historyOf([null, "criado", null], ["criado", "em_preparacao", "Ana"])), ["concluida 0 Loja", "saltada", "saltada", "atual 1 Ana", "por_fazer"]);
});

test("etapas: voltar atrás apaga as seguintes, e conta a última vez que se avançou", () => {
  const back = [[null, "criado", null], ["criado", "recebido", "Ana"], ["recebido", "aprovado", "Rui"], ["aprovado", "recebido", "Rui"]] as Parameters<typeof historyOf>;
  assert.deepEqual(stepsText("recebido", historyOf(...back)), ["concluida 0 Loja", "atual 1 Ana", "por_fazer", "por_fazer", "por_fazer"]);
  assert.deepEqual(stepsText("aprovado", historyOf(...back, ["recebido", "aprovado", "Eva"])), ["concluida 0 Loja", "concluida 1 Ana", "atual 4 Eva", "por_fazer", "por_fazer"]);
  // Voltar a uma que se tinha saltado: foi nesse momento que lá chegou.
  assert.deepEqual(stepsText("recebido", historyOf([null, "criado", null], ["criado", "aprovado", "Ana"], ["aprovado", "recebido", "Rui"])), ["concluida 0 Loja", "atual 2 Rui", "por_fazer", "por_fazer", "por_fazer"]);
});

test("etapas: arquivado mostra até onde chegou, e repor não muda as datas", () => {
  const all = historyOf([null, "criado", null], ["criado", "recebido", "Ana"], ["recebido", "arquivado", "Rui"], ["arquivado", "recebido", "Rui"]);
  assert.deepEqual(stepsText("arquivado", all.slice(1)), ["concluida 0 Loja", "concluida 1 Ana", "por_fazer", "por_fazer", "por_fazer"]);
  assert.deepEqual(stepsText("recebido", all), ["concluida 0 Loja", "atual 1 Ana", "por_fazer", "por_fazer", "por_fazer"]);
});

test("etapas: um pedido criado à mão já nasce recebido", () => {
  assert.deepEqual(stepsText("recebido", historyOf([null, "recebido", "Ana"])), ["concluida 0 Ana", "atual 0 Ana", "por_fazer", "por_fazer", "por_fazer"]);
});

test("etapas: com o histórico incompleto, o que não se sabe fica sem data", () => {
  assert.deepEqual(stepsText("em_preparacao", historyOf(["aprovado", "em_preparacao", "Ana"])), ["concluida", "concluida", "concluida", "atual 0 Ana", "por_fazer"]);
  assert.deepEqual(stepsText("entregue", []), ["concluida", "concluida", "concluida", "concluida", "atual"]);
  assert.deepEqual(stepsText("arquivado", []), ["concluida", "concluida", "por_fazer", "por_fazer", "por_fazer"]);
});
