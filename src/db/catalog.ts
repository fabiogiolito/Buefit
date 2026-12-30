/* Leituras sem cache do que está ativo: para gravar pedidos, para o admin, os scripts e os testes.
   As páginas da loja usam as versões com cache, em src/server. */
import { and, asc, eq } from "drizzle-orm";
import { safeDiets } from "../lib/catalog.ts";
import { activeMenu } from "../lib/menu.ts";
import type { PriceGroup } from "../lib/pricing.ts";
import type { Db, Tx } from "./index.ts";
import * as t from "./schema.ts";
import { defaultSettings, type Settings } from "./settings.ts";

export async function readCatalog(db: Db | Tx) {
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
    /* Uma categoria simples só aparece com preço unitário e pelo menos um produto ativo. */
    categories: categories.map((c) => ({ ...c, products: products.filter((p) => p.categoryId === c.id).map(safeDiets) }))
      .filter((c) => c.kind !== "simples" || c.weekly || (c.products.length > 0 && priceGroups.some((g) => g.categoryId === c.id))),
    priceGroups,
    ingredientCategories: ingredientCategories.map((c) => ({
      ...c,
      groups: ingredientGroups.filter((g) => g.categoryId === c.id),
      ingredients: ingredients.filter((i) => i.categoryId === c.id).map(safeDiets),
    })),
    poke: {
      types: pokeOptions.filter((o) => o.kind === "tipo").map(safeDiets),
      bases: pokeOptions.filter((o) => o.kind === "base").map(safeDiets),
      ingredients: pokeOptions.filter((o) => o.kind === "ingrediente").map(safeDiets),
    },
  };
}
export type Catalog = Awaited<ReturnType<typeof readCatalog>>;

/* Só as datas de cada menu publicado. Qual deles está no site depende da hora: activeMenu(). */
export const readPublishedMenus = (db: Db | Tx) => db.select({
  id: t.weeklyMenus.id, year: t.weeklyMenus.year, week: t.weeklyMenus.week, status: t.weeklyMenus.status,
  startsOn: t.weeklyMenus.startsOn, endsOn: t.weeklyMenus.endsOn, ordersFrom: t.weeklyMenus.ordersFrom,
}).from(t.weeklyMenus).where(eq(t.weeklyMenus.status, "publicado"));

/* categoryId liga a readCatalog().categories */
export async function readMenuItems(db: Db | Tx, menuId: number) {
  const items = await db.select().from(t.weeklyMenuItems)
    .where(and(eq(t.weeklyMenuItems.menuId, menuId), eq(t.weeklyMenuItems.active, true)))
    .orderBy(asc(t.weeklyMenuItems.position), asc(t.weeklyMenuItems.id));
  return items.map(safeDiets);
}

/* O menu que está no site nesse instante, com os seus itens. */
export async function readActiveMenu(db: Db | Tx, now: Date) {
  const menu = activeMenu(await readPublishedMenus(db), now);
  return menu && { ...menu, items: await readMenuItems(db, menu.id) };
}
export type ActiveMenu = NonNullable<Awaited<ReturnType<typeof readActiveMenu>>>;

export async function readSettings(db: Db | Tx): Promise<Settings> {
  const saved = Object.fromEntries((await db.select().from(t.settings)).map((row) => [row.key, row.value]));
  return Object.fromEntries(Object.entries(defaultSettings).map(([key, initial]) => [key, { ...initial, ...saved[key] }])) as Settings;
}
