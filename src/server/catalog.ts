import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/db";
import * as t from "@/db/schema";
import { safeDiets } from "@/lib/catalog";
import type { PriceGroup } from "@/lib/pricing";
import { tags } from "./cache";

/* Leituras da loja: só trazem o que está ativo. O admin lê diretamente da base de dados, sem cache. */

export async function getCatalog() {
  "use cache";
  cacheTag(tags.catalogo);
  cacheLife("hours"); // as gravações do admin invalidam logo; isto cobre alterações feitas por fora

  const [diets, sizes, categories, tiers, ingredientCategories, ingredientGroups, ingredients, pokeOptions, products] = await Promise.all([
    db.select().from(t.diets).where(eq(t.diets.active, true)).orderBy(asc(t.diets.position)),
    db.select().from(t.mealSizes).where(eq(t.mealSizes.active, true)).orderBy(asc(t.mealSizes.position), asc(t.mealSizes.id)),
    db.select().from(t.categories).where(eq(t.categories.active, true)).orderBy(asc(t.categories.position), asc(t.categories.id)),
    db.select().from(t.priceTiers).where(eq(t.priceTiers.active, true)).orderBy(asc(t.priceTiers.quantity)),
    db.select().from(t.ingredientCategories).where(eq(t.ingredientCategories.active, true)).orderBy(asc(t.ingredientCategories.position), asc(t.ingredientCategories.id)),
    db.select().from(t.ingredientGroups).orderBy(asc(t.ingredientGroups.position), asc(t.ingredientGroups.id)),
    db.select().from(t.ingredients).where(eq(t.ingredients.active, true)).orderBy(asc(t.ingredients.position), asc(t.ingredients.id)),
    db.select().from(t.pokeOptions).where(eq(t.pokeOptions.active, true)).orderBy(asc(t.pokeOptions.position), asc(t.pokeOptions.id)),
    db.select().from(t.products).where(eq(t.products.active, true)).orderBy(asc(t.products.position), asc(t.products.id)),
  ]);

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
export type Catalog = Awaited<ReturnType<typeof getCatalog>>;

/* Menu ativo: o publicado mais recente, como no site antigo. Um menu futuro fica em rascunho até ser a vez dele. */
export async function getActiveMenu() {
  "use cache";
  cacheTag(tags.menu);
  cacheLife("hours");

  const [menu] = await db.select().from(t.weeklyMenus).where(eq(t.weeklyMenus.status, "publicado"))
    .orderBy(desc(t.weeklyMenus.year), desc(t.weeklyMenus.week)).limit(1);
  if (!menu) return null;
  const items = await db.select().from(t.weeklyMenuItems)
    .where(and(eq(t.weeklyMenuItems.menuId, menu.id), eq(t.weeklyMenuItems.active, true)))
    .orderBy(asc(t.weeklyMenuItems.position), asc(t.weeklyMenuItems.id));
  return { id: menu.id, year: menu.year, week: menu.week, items: items.map(safeDiets) }; // items.categoryId liga a getCatalog().categories
}
export type ActiveMenu = NonNullable<Awaited<ReturnType<typeof getActiveMenu>>>;
