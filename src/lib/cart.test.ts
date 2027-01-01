import assert from "node:assert/strict";
import test from "node:test";
import { dietConflicts, findZone, lineKey, mergeLines, parseEntry, openDays, parseLines, repeatOrder, resolveCart, type CartRef, type ShopData } from "./cart.ts";

const item = (id: number, name: string, extraCents = 0) => ({ id, name, extraCents, violates: null, description: null, code: null, groupId: null, icon: null, color: null });
const tiers = (...pairs: [number, number][]) => pairs.map(([quantity, priceCents]) => ({ quantity, priceCents }));
const shop: ShopData = {
  diets: [],
  sizes: [{ id: 1, code: "M", weightGrams: 300 }],
  categories: [
    { id: 1, kind: "semanal", name: "Menu da semana", description: null, weekly: true, items: [item(10, "Frango com arroz")] },
    { id: 2, kind: "propria", name: "Personalizado", description: null, weekly: false, items: [] },
    { id: 3, kind: "poke", name: "Pokes", description: null, weekly: false, items: [] },
    { id: 4, kind: "simples", name: "Sobremesas", description: null, weekly: false, items: [item(10, "Mousse", 50)] },
    { id: 5, kind: "simples", name: "Sopas", description: null, weekly: true, items: [item(11, "Caldo verde")] },
  ],
  ingredientCategories: [
    { id: 1, name: "Base", groups: [], ingredients: [item(1, "Arroz")] },
    { id: 2, name: "Proteína", groups: [], ingredients: [item(2, "Frango"), item(3, "Salmão", 300)] },
  ],
  poke: { types: [item(1, "Salmão", 400)], bases: [item(2, "Quinoa")], ingredients: [3, 4, 5].map((id) => item(id, `I${id}`)), includedIngredients: 2, extraIngredientCents: 150 },
  priceGroups: [
    { categoryId: 1, sizeId: 1, kind: "semanal", label: "Menu da semana M", tiers: tiers([1, 760], [10, 7400]) },
    { categoryId: 2, sizeId: 1, kind: "propria", label: "Personalizado M", tiers: tiers([1, 900]) },
    { categoryId: 3, sizeId: null, kind: "poke", label: "Pokes", tiers: tiers([1, 1000]) },
    { categoryId: 4, sizeId: null, kind: "simples", label: "Sobremesas", tiers: tiers([1, 350]) },
    { categoryId: 5, sizeId: null, kind: "simples", label: "Sopas", tiers: tiers([1, 280]) },
  ],
  menu: { startsOn: "2026-12-28", endsOn: "2027-01-03" },
  discountPercent: 0,
};
const line = (ref: CartRef, quantity = 1) => ({ ref, quantity, seen: { name: "x", unitPriceCents: 1 } });

test("dias de entrega: os do menu; sem nenhum, os da primeira semana com dias, menos para itens do menu", () => {
  // 31 de dezembro é quinta: a semana seguinte começa a 4 de janeiro.
  const days = ["2026-12-31", "2027-01-01", "2027-01-03", "2027-01-04", "2027-01-06", "2027-01-11"].map((date) => ({ date, available: date !== "2027-01-01" }));
  const dates = (weekly: boolean, menu: ShopData["menu"], from = "2026-12-01") => openDays(days.filter((d) => d.date >= from), weekly, menu).map((d) => d.date);
  assert.deepEqual([dates(false, shop.menu), dates(true, shop.menu)], [["2026-12-31", "2027-01-03"], ["2026-12-31", "2027-01-03"]]);
  assert.deepEqual(dates(false, { startsOn: "2027-01-03", endsOn: "2027-01-04" }), ["2027-01-03", "2027-01-04"]); // o menu pode apanhar duas semanas
  assert.deepEqual([dates(false, null), dates(true, null)], [["2026-12-31", "2027-01-03"], []]);
  const over = { startsOn: "2026-12-21", endsOn: "2026-12-30" };
  assert.deepEqual([dates(false, over), dates(true, over)], [["2026-12-31", "2027-01-03"], []]);
  assert.deepEqual(dates(false, null, "2027-01-04"), ["2027-01-04", "2027-01-06"]);
  assert.deepEqual([dates(false, null, "2027-01-11"), dates(false, null, "2027-02-01")], [["2027-01-11"], []]);
});

test("resolve todos os tipos de linha", () => {
  const { lines, missing, totals } = resolveCart([
    line({ kind: "semanal", itemId: 10, sizeId: 1 }, 10),
    line({ kind: "propria", ingredientIds: [3, 3, 2], sizeId: 1 }), // três proteínas
    line({ kind: "poke", typeId: 1, baseId: 2, ingredientIds: [5, 3, 4] }),
    line({ kind: "simples", productId: 10 }),
    line({ kind: "simples", itemId: 11 }),
  ], shop);
  assert.equal(missing.length, 0);
  assert.deepEqual(lines.map((l) => [l.name, l.unitPriceCents, l.extraCents, l.menuItemId, l.productId]), [
    ["Frango com arroz", 760, 0, 10, null],
    ["Marmita personalizada", 1500, 600, null, null],
    ["Poke de Salmão", 1550, 550, null, null],
    ["Mousse", 400, 50, null, 10],
    ["Caldo verde", 280, 0, 11, null],
  ]);
  assert.deepEqual(lines[1].components.map((c) => [c.role, c.name]), [["Proteína", "Salmão"], ["Proteína", "Salmão"], ["Proteína", "Frango"]]);
  assert.equal(lines[2].description, "Base: Quinoa · I3, I4, I5");
  assert.equal(totals.totalCents, 7400 + 1500 + 1550 + 400 + 280);
});

test("o que desapareceu fica fora dos totais", () => {
  const cart = [line({ kind: "semanal", itemId: 10, sizeId: 1 }), line({ kind: "propria", ingredientIds: [1, 2, 9], sizeId: 1 }), line({ kind: "simples", itemId: 10 }), line({ kind: "semanal", itemId: 10, sizeId: 2 })];
  const now = resolveCart(cart, shop);
  assert.deepEqual([now.lines.length, now.missing.length, now.totals.totalCents], [1, 3, 760]);
  // O menu deixou de estar ativo
  const later = resolveCart(cart, { ...shop, categories: shop.categories.map((c) => (c.weekly ? { ...c, items: [] } : c)) });
  assert.deepEqual([later.lines.length, later.totals.totalCents], [0, 0]);
  // Um grupo sem preço unitário não está à venda
  assert.equal(resolveCart(cart, { ...shop, priceGroups: [] }).lines.length, 0);
});

test("repetir: junta o que ainda existe, também o prato que voltou com outro id, e diz o que ficou de fora", () => {
  const menu = { startsOn: "2026-12-14", endsOn: "2026-12-20" };
  const dish = (itemId: number, name: string, quantity = 1, sizeId = 1) => ({ ...line({ kind: "semanal", itemId, sizeId } as CartRef, quantity), seen: { name, unitPriceCents: 1 } });
  const all = repeatOrder({ menu, lines: [dish(3, "Frango com Arroz", 2), dish(10, "Frango com arroz")] }, shop);
  assert.deepEqual([all.gone, all.lines.map((l) => [l.ref, l.quantity, l.seen.unitPriceCents])], [null, [[{ kind: "semanal", itemId: 10, sizeId: 1 }, 3, 760]]]);
  const some = repeatOrder({ menu, lines: [dish(10, "Frango com arroz"), dish(4, "Lasanha"), dish(5, "Jardineira")] }, shop);
  assert.deepEqual([some.lines.length, some.gone], [1, { title: "2 pratos já não estão disponíveis", groups: [{ label: "Do menu da semana de 14 a 20 de dezembro", names: ["Lasanha", "Jardineira"] }], rest: "O resto da encomenda já está no carrinho." }]);
  const none = repeatOrder({ menu: null, lines: [dish(4, "Lasanha"), { ...line({ kind: "simples", productId: 99 }), seen: { name: "Tarte", unitPriceCents: 1 } }] }, shop);
  assert.deepEqual([none.lines, none.gone!.title, none.gone!.groups.map((g) => g.label)], [[], "2 itens já não estão disponíveis", ["Do menu da semana anterior", "Fora do menu da semana"]]);
});

test("linhas iguais somam; a ordem dos ingredientes só conta nas marmitas", () => {
  const poke = (ingredientIds: number[]): CartRef => ({ kind: "poke", typeId: 1, baseId: 2, ingredientIds });
  const own = (ingredientIds: number[]): CartRef => ({ kind: "propria", ingredientIds, sizeId: 1 });
  assert.equal(lineKey(poke([10, 9])), lineKey(poke([9, 10])));
  assert.notEqual(lineKey(own([1, 2, 3])), lineKey(own([3, 2, 1])));
  assert.notEqual(lineKey({ kind: "simples", itemId: 1 }), lineKey({ kind: "simples", productId: 1 }));
  assert.deepEqual(mergeLines([line(poke([3, 4]), 60)], [line(poke([4, 3]), 60), line(poke([3]))]).map((l) => l.quantity), [99, 1]);
});

test("dados ilegíveis", () => {
  assert.deepEqual([null, "x", { a: 1 }].map(parseLines), [[], [], []]);
  const good = line({ kind: "simples", productId: 10 }, 2);
  assert.deepEqual(parseLines([good, null, 3, { ref: good.ref, quantity: 1 }]), [good]);
  const bad: unknown[] = [
    { ref: good.ref, quantity: 0 }, { ref: good.ref, quantity: 100 }, { ref: good.ref, quantity: 1.5 }, { ref: { kind: "simples", productId: "1" }, quantity: 1 },
    { ref: { kind: "propria", ingredientIds: [1, 2], sizeId: 1 }, quantity: 1 }, { ref: { kind: "poke", typeId: 1, baseId: 2, ingredientIds: [3, 3] }, quantity: 1 },
  ];
  assert.deepEqual(bad.map(parseEntry), bad.map(() => null));
});

test("zona pelo id ou pelo nome antigo, e dietas por classificar", () => {
  const zones = [{ id: 1, name: "Lisboa", feeCents: 400 }];
  assert.deepEqual(["1", "Lisboa", "Porto", ""].map((z) => findZone(z, zones)?.id ?? null), [1, 1, null, null]);
  assert.deepEqual([dietConflicts(null, []), dietConflicts(null, ["ovo"]), dietConflicts(["ovo"], ["ovo", "soja"]), dietConflicts([], ["ovo"])], [[], null, ["ovo"], []]);
});

test("desconto do cliente em todos os tipos de linha: o total é a soma das parcelas, e com 0% nada muda", () => {
  const cart = [
    line({ kind: "semanal", itemId: 10, sizeId: 1 }, 10),
    line({ kind: "propria", ingredientIds: [3, 1, 2], sizeId: 1 }, 2),
    line({ kind: "poke", typeId: 1, baseId: 2, ingredientIds: [5, 3, 4] }),
    line({ kind: "simples", productId: 10 }, 3),
    line({ kind: "simples", itemId: 11 }),
  ];
  const normal = resolveCart(cart, shop);
  for (const percent of [0, 10, 15, 33, 100]) {
    const off = (cents: number) => Math.round((cents * (100 - percent)) / 100);
    const { lines, totals } = resolveCart(cart, { ...shop, discountPercent: percent });
    const mine = [off(760), off(900) + off(300), off(1000) + off(400) + off(150), off(350) + off(50), off(280)];
    assert.deepEqual(lines.map((l) => l.unitPriceCents - l.customerDiscountCents), mine, `${percent}%`);
    assert.deepEqual(lines.map((l) => l.unitPriceCents), normal.lines.map((l) => l.unitPriceCents)); // o preço gravado é sempre o normal
    assert.equal(totals.totalCents, 10 * off(740) + 2 * mine[1] + mine[2] + 3 * mine[3] + mine[4], `${percent}%`);
    assert.equal(totals.subtotalCents - totals.customerDiscountCents - totals.packDiscountCents, totals.totalCents);
  }
  assert.deepEqual(resolveCart(cart, { ...shop, discountPercent: 0 }), normal);
});
