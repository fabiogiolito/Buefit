/* Motor de preços: puro, em cêntimos, igual no browser (totais ao vivo) e no servidor (o que conta).
   Regras: o pacote aplica-se só ao preço base, os extras ficam de fora; conta por grupo (categoria)
   e tamanho; os pokes não contam. */

export type CategoryKind = "semanal" | "propria" | "poke" | "simples";

/* Só patamares ligados. quantity = 1 é o preço unitário. */
export type PriceTier = { quantity: number; priceCents: number };

export type PriceGroup = {
  categoryId: number;
  sizeId: number | null;
  kind: CategoryKind;
  label: string; // 'Menu da semana M'
  tiers: PriceTier[];
};

export type PricedItem = {
  categoryId: number;
  sizeId: number | null;
  quantity: number;
  unitPriceCents: number; // inclui extras
};

export const groupKey = (g: { categoryId: number; sizeId: number | null }) => `${g.categoryId}:${g.sizeId ?? ""}`;

/* Preço unitário base do grupo; null = o grupo não está à venda. */
export function unitPrice(tiers: PriceTier[]): number | null {
  return tiers.find((t) => t.quantity === 1)?.priceCents ?? null;
}

/* Maior pacote primeiro, resto a preço unitário. */
export function tierPrice(quantity: number, tiers: PriceTier[]): { totalCents: number; packs: number[] } {
  if (unitPrice(tiers) === null) throw new Error("Grupo sem preço unitário");
  let rest = quantity;
  let totalCents = 0;
  const packs: number[] = [];
  for (const tier of [...tiers].sort((a, b) => b.quantity - a.quantity)) {
    const times = Math.floor(rest / tier.quantity);
    totalCents += times * tier.priceCents;
    rest -= times * tier.quantity;
    if (tier.quantity > 1) packs.push(...Array<number>(times).fill(tier.quantity));
  }
  return { totalCents, packs };
}

const savingFor = (quantity: number, tiers: PriceTier[]) =>
  unitPrice(tiers)! * quantity - tierPrice(quantity, tiers).totalCents;

/* Tabela de pacotes: uma linha por quantidade e uma célula por grupo (null = esse grupo não a tem). */
export function packTable(groups: PriceGroup[]) {
  const quantities = [...new Set(groups.flatMap((g) => g.tiers.map((t) => t.quantity)))].sort((a, b) => a - b);
  return quantities.map((quantity) => ({
    quantity,
    cells: groups.map(({ tiers }) => {
      const tier = tiers.find((t) => t.quantity === quantity);
      return tier ? { eachCents: tier.priceCents / quantity, savingCents: Math.max(0, unitPrice(tiers)! * quantity - tier.priceCents) } : null;
    }),
  }));
}

/* Junta as quantidades por grupo, pela ordem em que aparecem no carrinho. */
function countByGroup(items: PricedItem[], groups: PriceGroup[]) {
  const counts = new Map<PriceGroup, number>();
  for (const item of items) {
    const group = groups.find((g) => groupKey(g) === groupKey(item));
    if (!group || group.kind === "poke") continue;
    counts.set(group, (counts.get(group) ?? 0) + item.quantity);
  }
  return [...counts];
}

/* Sem taxa de entrega: total final = totalCents + taxa da zona. */
export function orderTotals(items: PricedItem[], groups: PriceGroup[]) {
  const subtotalCents = items.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0);
  const packs = countByGroup(items, groups)
    .map(([group, quantity]) => ({
      categoryId: group.categoryId,
      sizeId: group.sizeId,
      label: group.label,
      packs: tierPrice(quantity, group.tiers).packs,
      quantity,
      savingCents: savingFor(quantity, group.tiers),
    }))
    .filter((p) => p.savingCents > 0);
  const discountCents = packs.reduce((sum, p) => sum + p.savingCents, 0);
  return { subtotalCents, discountCents, totalCents: subtotalCents - discountCents, packs };
}

/* Grupo de marmitas mais perto de desbloquear um pacote maior ("mais 3 e…"), ou null. */
export function packProgress(items: PricedItem[], groups: PriceGroup[]) {
  let best: { categoryId: number; sizeId: number | null; label: string; quantity: number; next: number; gap: number; extraSavingCents: number } | null = null;
  for (const [group, quantity] of countByGroup(items, groups)) {
    if (group.kind === "simples") continue;
    const next = Math.min(...group.tiers.map((t) => t.quantity).filter((q) => q > 1 && q > quantity));
    if (next === Infinity) continue;
    const gap = next - quantity;
    if (best && gap >= best.gap) continue;
    const nextPrice = group.tiers.find((t) => t.quantity === next)!.priceCents;
    best = {
      categoryId: group.categoryId, sizeId: group.sizeId, label: group.label, quantity, next, gap,
      extraSavingCents: unitPrice(group.tiers)! * next - nextPrice - savingFor(quantity, group.tiers),
    };
  }
  return best;
}

/* Base + extras das escolhas + ingredientes acima dos incluídos. */
export function pokePrice(
  baseCents: number,
  choices: { type: { extraCents: number }; base: { extraCents: number }; ingredients: { extraCents: number }[] },
  rules: { includedIngredients: number; extraIngredientCents: number },
): number {
  const extras = [choices.type, choices.base, ...choices.ingredients].reduce((sum, c) => sum + c.extraCents, 0);
  return baseCents + extras + Math.max(0, choices.ingredients.length - rules.includedIngredients) * rules.extraIngredientCents;
}
