import assert from "node:assert/strict";
import test from "node:test";
import { evaluate, legacyExists, parsePrices, readLegacy } from "../../scripts/legacy.ts";
import { customerDiscount, customerGroups, off, orderTotals, packProgress, packTable, pokePrice, tierPrice, type PricedItem, type PriceGroup } from "./pricing.ts";

const weekM: PriceGroup = {
  categoryId: 1, sizeId: 1, kind: "semanal", label: "Menu da semana M",
  tiers: [[1, 760], [10, 7400], [15, 10800]].map(([quantity, priceCents]) => ({ quantity, priceCents })),
};
const ownM: PriceGroup = { ...weekM, categoryId: 2, kind: "propria", label: "Personalizado M", tiers: [{ quantity: 1, priceCents: 900 }, { quantity: 10, priceCents: 8800 }] };
const poke: PriceGroup = { categoryId: 3, sizeId: null, kind: "poke", label: "Pokes", tiers: [{ quantity: 1, priceCents: 1000 }, { quantity: 2, priceCents: 1 }] };
const item = (group: PriceGroup, quantity: number, extra = 0): PricedItem =>
  ({ categoryId: group.categoryId, sizeId: group.sizeId, quantity, unitPriceCents: group.tiers[0].priceCents + extra });

test("maior pacote primeiro, resto a preço unitário", () => {
  assert.deepEqual(tierPrice(27, weekM.tiers), { totalCents: 10800 + 7400 + 2 * 760, packs: [15, 10] });
});

test("os extras ficam fora do pacote, grupos não se misturam e pokes não contam", () => {
  const totals = orderTotals([item(ownM, 6, 300), item(ownM, 4), item(weekM, 9), item(poke, 2)], [weekM, ownM, poke]);
  assert.equal(totals.subtotalCents, 6 * 1200 + 4 * 900 + 9 * 760 + 2000);
  assert.equal(totals.discountCents, 200);
  assert.deepEqual(totals.packs.map((p) => p.label), ["Personalizado M"]);
});

test("ingredientes de poke acima dos incluídos pagam-se", () => {
  const choice = (extraCents: number) => ({ extraCents });
  const rules = { includedIngredients: 5, extraIngredientCents: 150 };
  assert.equal(pokePrice(1000, { type: choice(400), base: choice(0), ingredients: Array(7).fill(choice(0)) }, rules), 1700);
});

test("tabela de pacotes: preço por unidade, poupança nunca negativa e quantidades em falta", () => {
  const large: PriceGroup = { ...weekM, sizeId: 2, tiers: [{ quantity: 1, priceCents: 900 }, { quantity: 5, priceCents: 4600 }] };
  assert.deepEqual(packTable([weekM, large]), [
    { quantity: 1, cells: [{ eachCents: 760, savingCents: 0 }, { eachCents: 900, savingCents: 0 }] },
    { quantity: 5, cells: [null, { eachCents: 920, savingCents: 0 }] },
    { quantity: 10, cells: [{ eachCents: 740, savingCents: 200 }, null] },
    { quantity: 15, cells: [{ eachCents: 720, savingCents: 600 }, null] },
  ]);
});

/* Compara com a implementação original em milhares de carrinhos. Só deixa de correr quando os ficheiros
   antigos forem apagados, depois do lançamento. */
const files = ["data/ingredientes.js", "data/semanas.js", "data/pokes.js", "data/sobremesas.js", "data/zonas.js", "data/precos.js", "javascript/funcoes.js"];
test("mesmos resultados que o site antigo", { skip: !files.every(legacyExists) }, () => {
  type OldItem = { kind: string; tag: string; qty: number; price: number; extra: number };
  type OldPack = { label: string; packs: number[]; count: number; saving: number };
  const old = evaluate<{
    PRECOS: Record<string, Record<string, unknown>>; GROUP_LABELS: Record<string, string>;
    orderTotals(items: OldItem[]): { subtotal: number; discount: number; total: number; packs: OldPack[] };
    packProgress(items: OldItem[]): { label: string; count: number; next: number; gap: number; extraSaving: number } | null;
    pokePriceFor(type: unknown[], base: unknown[], ings: unknown[][]): number;
    POKE_INCLUDED_INGS: number; POKE_EXTRA_ING: number;
  }>(files.map(readLegacy), ["PRECOS", "GROUP_LABELS", "orderTotals", "packProgress", "pokePriceFor", "POKE_INCLUDED_INGS", "POKE_EXTRA_ING"]);
  const cents = (euros: number) => Math.round(euros * 100);

  const kinds = ["semanal", "propria", "poke", "sobremesa", "sopa", "sumo"];
  const sizes = ["M", "L"];
  const sold = parsePrices(readLegacy("data/precos.js")).filter((t) => t.active);
  const groups: PriceGroup[] = kinds.flatMap((kind, i) => (i < 2 ? sizes : [null]).map((size) => ({
    categoryId: i, sizeId: size ? sizes.indexOf(size) : null,
    kind: i < 3 ? (kind as "semanal" | "propria" | "poke") : "simples",
    label: old.GROUP_LABELS[kind] + (size ? ` ${size}` : ""),
    tiers: sold.filter((t) => t.group === kind && t.size === size).map((t) => ({ quantity: t.quantity, priceCents: cents(t.price) })),
  })));

  let seed = 42; // sequência fixa: uma falha repete-se sempre
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

  for (let round = 0; round < 5000; round++) {
    const before: OldItem[] = [];
    const after: PricedItem[] = [];
    for (let line = random(7); line >= 0; line--) {
      const group = groups[random(groups.length)];
      const kind = kinds[group.categoryId];
      const qty = 1 + random(random(4) ? 12 : 130);
      const extra = random(7) * 50;
      const base = group.tiers.find((t) => t.quantity === 1)!.priceCents;
      before.push({ kind, tag: group.sizeId === null ? kind.toUpperCase() : sizes[group.sizeId], qty, price: (base + extra) / 100, extra: extra / 100 });
      after.push({ categoryId: group.categoryId, sizeId: group.sizeId, quantity: qty, unitPriceCents: base + extra });
    }
    const a = old.orderTotals(before);
    const b = orderTotals(after, groups);
    assert.deepEqual([b.subtotalCents, b.discountCents, b.totalCents], [cents(a.subtotal), cents(a.discount), cents(a.total)]);
    assert.deepEqual(b.packs.map((p) => [p.label, p.packs, p.quantity, p.savingCents]), Array.from(a.packs, (p) => [p.label, [...p.packs], p.count, cents(p.saving)]));

    const x = old.packProgress(before);
    const y = packProgress(after, groups);
    assert.deepEqual(y && [y.label, y.quantity, y.next, y.gap, y.extraSavingCents], x && [x.label, x.count, x.next, x.gap, cents(x.extraSaving)]);

    const choice = () => random(5) * 50;
    const [type, base, ...ingredients] = Array.from({ length: 2 + random(11) }, choice);
    assert.equal(
      pokePrice(1000, { type: { extraCents: type }, base: { extraCents: base }, ingredients: ingredients.map((extraCents) => ({ extraCents })) },
        { includedIngredients: old.POKE_INCLUDED_INGS, extraIngredientCents: cents(old.POKE_EXTRA_ING) }) - 1000,
      cents(old.pokePriceFor(["", type / 100], ["", base / 100], ingredients.map((e) => ["", e / 100])) - (old.PRECOS.poke[1] as number)),
    );
  }
});

test("desconto do cliente: o exemplo combinado, 76,00 € que ficam em 66,60 €", () => {
  const groups = customerGroups([weekM], 10);
  const mine = (quantity: number): PricedItem => ({ ...item(weekM, quantity), customerDiscountCents: customerDiscount({ unitPriceCents: 760, extraCents: 0, components: [] }, 10) });
  const totals = orderTotals([mine(10)], groups);
  assert.deepEqual([totals.subtotalCents, totals.customerDiscountCents, totals.packDiscountCents, totals.discountCents, totals.totalCents], [7600, 760, 180, 940, 6660]);
  assert.equal(packProgress([mine(8)], groups)!.extraSavingCents, 180); // a poupança também é a preços do cliente
});

test("desconto do cliente: cada parcela arredonda-se à parte e um pacote que não divide certo fica em cêntimos inteiros", () => {
  const parts = { unitPriceCents: 1555, extraCents: 555, components: [{ extraCents: 0 }, { extraCents: 255 }] }; // 10,00 + 2,55 + 3,00 de adicionais
  for (const percent of [10, 15, 33, 100]) assert.equal(1555 - customerDiscount(parts, percent), off(1000, percent) + off(255, percent) + off(300, percent));
  assert.equal(customerDiscount(parts, 0), 0);
  // Componentes que somam mais do que o suplemento gravado (pedidos antigos): conta o suplemento inteiro.
  assert.equal(customerDiscount({ unitPriceCents: 1200, extraCents: 200, components: [{ extraCents: 300 }] }, 15), 180);

  const odd: PriceGroup = { ...weekM, tiers: [{ quantity: 1, priceCents: 760 }, { quantity: 3, priceCents: 2200 }] }; // 7,333… € cada
  assert.deepEqual([10, 15, 33, 100].map((p) => customerGroups([odd], p)[0].tiers[1].priceCents), [1980, 1869, 1473, 0]);
  const same = [odd];
  assert.equal(customerGroups(same, 0), same);
});
