/* Leitura do catálogo ativo, sem cache: serve o admin, os scripts e os testes.
   A loja usa getCatalog(), em src/server/catalog.ts, que é esta com cache. */
import { asc, eq } from "drizzle-orm";
import type { PriceGroup } from "../lib/pricing.ts";
import type { Db, Tx } from "./index.ts";
import * as t from "./schema.ts";
import { defaultSettings } from "./settings.ts";

export async function loadCatalog(db: Db | Tx) {
  // Uma de cada vez: dentro de uma transação há uma só ligação.
  const diets = await db.select().from(t.diets).where(eq(t.diets.active, true)).orderBy(asc(t.diets.position));
  const sizes = await db.select().from(t.mealSizes).where(eq(t.mealSizes.active, true)).orderBy(asc(t.mealSizes.position), asc(t.mealSizes.id));
  const categories = await db.select().from(t.categories).where(eq(t.categories.active, true)).orderBy(asc(t.categories.position), asc(t.categories.id));
  const tiers = await db.select().from(t.priceTiers).where(eq(t.priceTiers.active, true)).orderBy(asc(t.priceTiers.quantity));
  const ingredientCategories = await db.select().from(t.ingredientCategories).where(eq(t.ingredientCategories.active, true)).orderBy(asc(t.ingredientCategories.position), asc(t.ingredientCategories.id));
  const ingredientGroups = await db.select().from(t.ingredientGroups).orderBy(asc(t.ingredientGroups.position), asc(t.ingredientGroups.id));
  const ingredients = await db.select().from(t.ingredients).where(eq(t.ingredients.active, true)).orderBy(asc(t.ingredients.position), asc(t.ingredients.id));
  const pokeOptions = await db.select().from(t.pokeOptions).where(eq(t.pokeOptions.active, true)).orderBy(asc(t.pokeOptions.position), asc(t.pokeOptions.id));
  const products = await db.select().from(t.products).where(eq(t.products.active, true)).orderBy(asc(t.products.position), asc(t.products.id));

  /* Um grupo por categoria (e por tamanho, nas marmitas). Sem preço unitário ativo, não está à venda. */
  const priceGroups: PriceGroup[] = categories.flatMap((category) => {
    const sized = category.kind === "semanal" || category.kind === "propria";
    return (sized ? sizes : [null]).map((size) => ({
      categoryId: category.id,
      sizeId: size?.id ?? null,
      kind: category.kind,
      label: size ? `${category.name} ${size.code}` : category.name,
      tiers: tiers
        .filter((tier) => tier.categoryId === category.id && tier.sizeId === (size?.id ?? null))
        .map(({ quantity, priceCents }) => ({ quantity, priceCents })),
    }));
  }).filter((group) => group.tiers.some((tier) => tier.quantity === 1));

  return {
    diets,
    sizes,
    categories: categories.map((c) => ({ ...c, products: products.filter((p) => p.categoryId === c.id) })),
    priceGroups,
    ingredientCategories: ingredientCategories.map((c) => ({
      ...c,
      groups: ingredientGroups.filter((g) => g.categoryId === c.id),
      ingredients: ingredients.filter((i) => i.categoryId === c.id),
    })),
    poke: {
      types: pokeOptions.filter((o) => o.kind === "tipo"),
      bases: pokeOptions.filter((o) => o.kind === "base"),
      ingredients: pokeOptions.filter((o) => o.kind === "ingrediente"),
    },
  };
}
export type Catalog = Awaited<ReturnType<typeof loadCatalog>>;

export async function loadPokeRules(db: Db | Tx) {
  const [row] = await db.select().from(t.settings).where(eq(t.settings.key, "poke"));
  return { ...defaultSettings.poke, ...row?.value } as typeof defaultSettings.poke;
}
