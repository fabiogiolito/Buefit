/* Carrinho: puro, igual no browser (o que se mostra) e no servidor (o que se grava).
   Uma linha guarda só referências ao catálogo; nome, preço e componentes resolvem-se sempre
   contra o catálogo atual. É isso que garante que o total mostrado é o total gravado. */
import { datesText, formatDate, formatRange } from "./dates.ts";
import type { DeliveryDay } from "./delivery.ts";
import { dishKey, inPeriod, type Period } from "./menu.ts";
import { customerDiscount, customerGroups, groupKey, orderTotals, pokePrice, unitPrice, type CategoryKind, type PriceGroup } from "./pricing.ts";

export const MAX_LINES = 50;
export const MAX_QUANTITY = 99;
export const SLOTS = 3; // compartimentos de uma marmita

export type CartRef =
  | { kind: "semanal"; itemId: number; sizeId: number }
  | { kind: "propria"; ingredientIds: number[]; sizeId: number } // por ordem de compartimento
  | { kind: "poke"; typeId: number; baseId: number; ingredientIds: number[] }
  | { kind: "simples"; productId: number } // sobremesas e outros produtos fixos
  | { kind: "simples"; itemId: number }; // sopas e sumos do menu da semana

export type CartEntry = { ref: CartRef; quantity: number };
/* seen: o que o cliente viu quando adicionou, só para os avisos de alterações. */
export type CartLine = CartEntry & { seen: { name: string; unitPriceCents: number } };

/* ---------- Dados da loja ---------- */

type Item = { id: number; name: string; extraCents: number; violates: string[] | null };
export type ShopItem = Item & { description: string | null };
export type ShopIngredient = Item & { code: string | null; groupId: number | null; icon: string | null };
export type ShopPokeOption = Item & { color: string | null };

export type ShopData = {
  diets: { key: string; name: string; type: "alergeneo" | "dieta" }[];
  sizes: { id: number; code: string; weightGrams: number | null }[];
  /* items: do menu ativo quando weekly, senão os produtos da categoria */
  categories: { id: number; kind: CategoryKind; name: string; description: string | null; weekly: boolean; items: ShopItem[] }[];
  ingredientCategories: { id: number; name: string; groups: { id: number; name: string }[]; ingredients: ShopIngredient[] }[];
  poke: { types: ShopPokeOption[]; bases: ShopPokeOption[]; ingredients: ShopPokeOption[]; includedIngredients: number; extraIngredientCents: number };
  priceGroups: PriceGroup[]; // sempre a preços normais, como os suplementos
  discountPercent: number; // do cliente identificado; 0 = sem desconto
  menu: Period | null; // dias de entrega do menu que está no site
};

export type ShopZone = { id: number; name: string; feeCents: number };

const item = ({ id, name, extraCents, violates }: Item): Item => ({ id, name, extraCents, violates });

type CatalogInput = Pick<ShopData, "diets" | "sizes" | "priceGroups"> & {
  categories: (Omit<ShopData["categories"][number], "items"> & { products: ShopItem[] })[];
  ingredientCategories: { id: number; name: string; groups: { id: number; name: string }[]; ingredients: (Item & { legacyCode: string | null; groupId: number | null; icon: string | null })[] }[];
  poke: Record<"types" | "bases" | "ingredients", ShopPokeOption[]>;
};

/* Junta catálogo, menu ativo e regras dos pokes, só com os campos de que a loja precisa. `discountPercent` é só o de um cliente identificado. */
export function shopData(
  catalog: CatalogInput,
  menu: ({ items: (Item & { categoryId: number })[] } & Partial<Period>) | null,
  poke: { includedIngredients: number; extraIngredientCents: number },
  discountPercent = 0,
): ShopData {
  const option = (o: ShopPokeOption): ShopPokeOption => ({ ...item(o), color: o.color });
  return {
    diets: catalog.diets.map(({ key, name, type }) => ({ key, name, type })),
    sizes: catalog.sizes.map(({ id, code, weightGrams }) => ({ id, code, weightGrams })),
    categories: catalog.categories.map(({ id, kind, name, description, weekly, products }) => ({
      id, kind, name, description, weekly,
      items: weekly
        ? (menu?.items ?? []).filter((i) => i.categoryId === id).map((i) => ({ ...item(i), description: null }))
        : products.map((p) => ({ ...item(p), description: p.description })),
    })),
    ingredientCategories: catalog.ingredientCategories.map(({ id, name, groups, ingredients }) => ({
      id, name,
      groups: groups.map((g) => ({ id: g.id, name: g.name })),
      ingredients: ingredients.map((i) => ({ ...item(i), code: i.legacyCode, groupId: i.groupId, icon: i.icon })),
    })),
    poke: {
      types: catalog.poke.types.map(option), bases: catalog.poke.bases.map(option), ingredients: catalog.poke.ingredients.map(option),
      includedIngredients: poke.includedIngredients, extraIngredientCents: poke.extraIngredientCents,
    },
    priceGroups: catalog.priceGroups, discountPercent,
    menu: menu?.startsOn && menu.endsOn ? { startsOn: menu.startsOn, endsOn: menu.endsOn } : null,
  };
}

/* ---------- Ler dados que vêm de fora (localStorage ou browser) ---------- */

const isId = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) <= 2147483647;
const isIds = (value: unknown, max: number): value is number[] => Array.isArray(value) && value.length > 0 && value.length <= max && value.every(isId);

export function parseRef(value: unknown): CartRef | null {
  if (typeof value !== "object" || value === null) return null;
  const { kind, itemId, sizeId, ingredientIds, typeId, baseId, productId } = value as Record<string, unknown>;
  if (kind === "semanal" && isId(itemId) && isId(sizeId)) return { kind, itemId, sizeId };
  if (kind === "propria" && isIds(ingredientIds, SLOTS) && ingredientIds.length === SLOTS && isId(sizeId)) return { kind, ingredientIds, sizeId };
  if (kind === "poke" && isId(typeId) && isId(baseId) && isIds(ingredientIds, 100) && new Set(ingredientIds).size === ingredientIds.length) return { kind, typeId, baseId, ingredientIds };
  if (kind === "simples" && isId(productId)) return { kind, productId };
  if (kind === "simples" && isId(itemId)) return { kind, itemId };
  return null;
}

/* null se não for uma linha válida. */
export function parseEntry(value: unknown): CartEntry | null {
  const { ref, quantity } = (value ?? {}) as Record<string, unknown>;
  const parsed = parseRef(ref);
  return parsed && Number.isInteger(quantity) && (quantity as number) >= 1 && (quantity as number) <= MAX_QUANTITY
    ? { ref: parsed, quantity: quantity as number } : null;
}

/* O que estiver ilegível fica de fora, sem erro. */
export function parseLines(value: unknown): CartLine[] {
  if (!Array.isArray(value)) return [];
  const lines = value.flatMap((line): CartLine[] => {
    const entry = parseEntry(line);
    const seen = (line as { seen?: { name?: unknown; unitPriceCents?: unknown } } | null)?.seen;
    return entry && typeof seen?.name === "string" && typeof seen.unitPriceCents === "number"
      ? [{ ...entry, seen: { name: seen.name, unitPriceCents: seen.unitPriceCents } }] : [];
  });
  return mergeLines([], lines);
}

/* ---------- Linhas ---------- */

/* Itens iguais têm a mesma chave. A ordem dos ingredientes conta nas marmitas, mas não nos pokes. */
export function lineKey(ref: CartRef): string {
  switch (ref.kind) {
    case "semanal": return `semanal:${ref.itemId}:${ref.sizeId}`;
    case "propria": return `propria:${ref.ingredientIds.join("+")}:${ref.sizeId}`;
    case "poke": return `poke:${ref.typeId}:${ref.baseId}:${[...ref.ingredientIds].sort((a, b) => a - b).join("+")}`;
    case "simples": return "productId" in ref ? `produto:${ref.productId}` : `item:${ref.itemId}`;
  }
}

/* Junta linhas às que já existem, somando as iguais, dentro dos limites. */
export function mergeLines(lines: CartLine[], added: CartLine[]): CartLine[] {
  const merged = new Map(lines.map((line) => [lineKey(line.ref), line]));
  for (const line of added) {
    const key = lineKey(line.ref);
    const existing = merged.get(key);
    if (!existing && merged.size >= MAX_LINES) continue;
    merged.set(key, { ...(existing ?? line), quantity: Math.min(MAX_QUANTITY, (existing?.quantity ?? 0) + line.quantity) });
  }
  return [...merged.values()];
}

export type LineComponent = { role: string; name: string; extraCents: number; ingredientId: number | null; pokeOptionId: number | null };
export type ResolvedItem = {
  kind: CategoryKind;
  categoryId: number;
  categoryName: string;
  sizeId: number | null;
  sizeName: string | null;
  menuItemId: number | null;
  productId: number | null;
  name: string;
  description: string | null;
  unitPriceCents: number; // preço normal, inclui extraCents
  extraCents: number;
  customerDiscountCents: number; // por unidade: o cliente paga unitPriceCents − customerDiscountCents
  components: LineComponent[];
};
export type ResolvedLine = ResolvedItem & CartEntry & { key: string };

/* null = já não existe ou deixou de estar à venda. */
export function resolveItem(ref: CartRef, shop: ShopData): ResolvedItem | null {
  const found = findItem(ref, shop);
  return found && { ...found, customerDiscountCents: customerDiscount(found, shop.discountPercent) };
}

function findItem(ref: CartRef, shop: ShopData): Omit<ResolvedItem, "customerDiscountCents"> | null {
  const sizeId = "sizeId" in ref ? ref.sizeId : null;
  const size = shop.sizes.find((s) => s.id === sizeId) ?? null;
  if (sizeId !== null && !size) return null;

  const found = ref.kind === "semanal" || ref.kind === "simples"
    ? shop.categories.filter((c) => c.kind === ref.kind && c.weekly === "itemId" in ref)
      .flatMap((category) => category.items.map((entry) => ({ category, entry })))
      .find(({ entry }) => entry.id === ("itemId" in ref ? ref.itemId : ref.productId))
    : undefined;
  const category = found?.category ?? shop.categories.find((c) => c.kind === ref.kind && ref.kind !== "semanal" && ref.kind !== "simples");
  if (!category) return null;
  const group = shop.priceGroups.find((g) => groupKey(g) === groupKey({ categoryId: category.id, sizeId }));
  const baseCents = group ? unitPrice(group.tiers) : null;
  if (baseCents === null) return null;

  const common = {
    kind: category.kind, categoryId: category.id, categoryName: category.name,
    sizeId, sizeName: size?.code ?? null, menuItemId: null, productId: null, description: null,
  };

  if (ref.kind === "propria") {
    const components = ref.ingredientIds.flatMap((id): LineComponent[] => {
      const owner = shop.ingredientCategories.find((c) => c.ingredients.some((i) => i.id === id));
      const ingredient = owner?.ingredients.find((i) => i.id === id);
      return owner && ingredient ? [{ role: owner.name, name: ingredient.name, extraCents: ingredient.extraCents, ingredientId: id, pokeOptionId: null }] : [];
    });
    if (components.length !== ref.ingredientIds.length) return null;
    const extraCents = components.reduce((sum, c) => sum + c.extraCents, 0);
    return { ...common, name: "Marmita personalizada", description: components.map((c) => c.name).join(" + "), unitPriceCents: baseCents + extraCents, extraCents, components };
  }

  if (ref.kind === "poke") {
    const type = shop.poke.types.find((o) => o.id === ref.typeId);
    const base = shop.poke.bases.find((o) => o.id === ref.baseId);
    const ingredients = shop.poke.ingredients.filter((o) => ref.ingredientIds.includes(o.id)); // pela ordem do catálogo
    if (!type || !base || ingredients.length !== ref.ingredientIds.length) return null;
    const unitPriceCents = pokePrice(baseCents, { type, base, ingredients }, shop.poke);
    const component = (role: string) => (o: ShopPokeOption): LineComponent => ({ role, name: o.name, extraCents: o.extraCents, ingredientId: null, pokeOptionId: o.id });
    return {
      ...common, name: `Poke de ${type.name}`, description: `Base: ${base.name} · ${ingredients.map((i) => i.name).join(", ")}`,
      unitPriceCents, extraCents: unitPriceCents - baseCents,
      components: [component("Tipo")(type), component("Base")(base), ...ingredients.map(component("Ingrediente"))],
    };
  }

  if (!found) return null;
  const { entry } = found;
  return {
    ...common, name: entry.name, description: entry.description,
    menuItemId: "itemId" in ref ? entry.id : null, productId: "itemId" in ref ? null : entry.id,
    unitPriceCents: baseCents + entry.extraCents, extraCents: entry.extraCents, components: [],
  };
}

/* Linhas com nome, preço e componentes atuais, os totais (sem entrega) e o que já não está disponível. */
export function resolveCart<T extends CartEntry>(entries: T[], shop: ShopData) {
  const lines: ResolvedLine[] = [];
  const missing: (T & { key: string })[] = [];
  for (const entry of entries) {
    const key = lineKey(entry.ref);
    const resolved = resolveItem(entry.ref, shop);
    if (resolved) lines.push({ ...resolved, ref: entry.ref, quantity: entry.quantity, key });
    else missing.push({ ...entry, key });
  }
  return { lines, missing, totals: orderTotals(lines, customerGroups(shop.priceGroups, shop.discountPercent)) };
}

/* Uma encomenda anterior com o que ainda se vende. Um prato que voltou noutro menu tem outro id: encontra-se pelo nome.
   `gone` é o aviso do que ficou de fora, null se veio tudo; `menu` são as datas do menu dessa encomenda. */
export function repeatOrder(last: { lines: CartLine[]; menu: Period | null }, shop: ShopData) {
  const { lines, missing } = resolveCart(last.lines.map((line) => {
    const { ref } = line;
    if (!("itemId" in ref)) return line;
    const items = shop.categories.filter((c) => c.weekly && c.kind === ref.kind).flatMap((c) => c.items);
    const now = items.find((i) => i.id === ref.itemId) ?? items.find((i) => dishKey(i.name) === dishKey(line.seen.name));
    return now ? { ...line, ref: { ...ref, itemId: now.id } } : line;
  }), shop);
  const names = (weekly: boolean) => [...new Set(missing.filter((m) => isWeekly(m.ref) === weekly).map((m) => m.seen.name))];
  const [dishes, others] = [names(true), names(false)];
  const count = dishes.length + others.length;
  const noun = others.length || missing.some((m) => m.ref.kind !== "semanal") ? ["item", "itens"] : ["prato", "pratos"];
  const gone = !count ? null : {
    title: count === 1 ? `1 ${noun[0]} já não está disponível` : `${count} ${noun[1]} já não estão disponíveis`,
    groups: [
      { label: `Do menu da semana${last.menu ? ` de ${formatRange(last.menu.startsOn, last.menu.endsOn)}` : " anterior"}`, names: dishes },
      { label: "Fora do menu da semana", names: others },
    ].filter((g) => g.names.length),
    rest: lines.length ? "O resto da encomenda já está no carrinho." : "O carrinho continua vazio: escolhe do menu atual.",
  };
  return { lines: mergeLines([], lines.map((l) => ({ ref: l.ref, quantity: l.quantity, seen: { name: l.name, unitPriceCents: l.unitPriceCents } }))), gone };
}

/* ---------- Dia de entrega ---------- */

/* Marmitas, sopas e sumos do menu da semana. */
export const isWeekly = (ref: CartRef) => "itemId" in ref;

export { openDays } from "./delivery.ts"; // os dias que se podem escolher

/* Os dias em que o menu ainda se entrega, dos que a loja mostra. Um dia cheio conta; um sem entregas tem capacidade 0. */
export const menuDays = (days: DeliveryDay[], menu: Period | null): string[] =>
  days.filter((d) => menu !== null && d.capacity > 0 && inPeriod(d.date, menu)).map((d) => d.date);

/* 'Entregas de segunda, 4 a sexta, 8 de janeiro' antes da primeira entrega; depois, 'Entregas até sexta-feira, 8 de janeiro'.
   `days` começa sempre em hoje. */
export function menuDaysText(days: DeliveryDay[], menu: Period | null): string | null {
  const dates = menuDays(days, menu);
  if (!dates.length) return null;
  return `Entregas ${dates[0] > days[0].date ? datesText(dates) : `até ${formatDate(dates.at(-1)!)}`}`;
}

/* Zona guardada no browser: o id, ou o nome (como o site antigo guardava). */
export const findZone = (saved: string, zones: ShopZone[]) => zones.find((z) => String(z.id) === saved || z.name === saved) ?? null;

/* ---------- Dietas ---------- */

/* conflicts: restrições escolhidas que o item não respeita. null = o item está por classificar:
   com um filtro ativo tem de se dizer, nunca o mostrar como compatível. */
export function dietConflicts(violates: string[] | null, active: string[]): string[] | null {
  if (!active.length) return [];
  return violates && active.filter((diet) => violates.includes(diet));
}
