import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import * as t from "@/db/schema";
import { nextCode } from "@/lib/catalog";
import { readDiets } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { itemState } from "../components/state";
import { CatalogEditor, type CatalogItem, type CatalogList } from "./catalog-editor";

export const metadata: Metadata = { title: "Catálogo" };

type Row = Pick<typeof t.ingredients.$inferSelect, "id" | "name" | "extraCents" | "violates" | "unreviewed" | "active" | "archivedAt">;
const item = (row: Row, extra: Partial<CatalogItem> = {}): CatalogItem => ({
  id: row.id, name: row.name, extraCents: row.extraCents, diets: { violates: row.violates, unreviewed: row.unreviewed },
  state: itemState(row), code: null, icon: null, color: null, groupId: null, ...extra,
});

export default async function Page() {
  await requireUser();
  const [ingredientCategories, groups, ingredients, pokeOptions, categories, products, tiers, diets] = await Promise.all([
    db.select().from(t.ingredientCategories).orderBy(asc(t.ingredientCategories.position)),
    db.select().from(t.ingredientGroups).orderBy(asc(t.ingredientGroups.position), asc(t.ingredientGroups.id)),
    db.select().from(t.ingredients).orderBy(asc(t.ingredients.position), asc(t.ingredients.id)),
    db.select().from(t.pokeOptions).orderBy(asc(t.pokeOptions.position), asc(t.pokeOptions.id)),
    db.select().from(t.categories).where(and(eq(t.categories.kind, "simples"), eq(t.categories.weekly, false))).orderBy(asc(t.categories.position), asc(t.categories.id)),
    db.select().from(t.products).orderBy(asc(t.products.position), asc(t.products.id)),
    db.select().from(t.priceTiers).where(and(eq(t.priceTiers.quantity, 1), eq(t.priceTiers.active, true))),
    readDiets(),
  ]);
  const codes = ingredients.map((i) => i.legacyCode);
  const plural: Record<string, string> = { B: "Bases", A: "Acompanhamentos", P: "Proteínas" };

  const meals: CatalogList[] = ingredientCategories.map((c) => ({
    key: `ingredients-${c.id}`, title: plural[c.code] ?? c.name, scope: { list: "ingredients", parent: c.id }, nextCode: nextCode(c.code, codes),
    groups: groups.filter((g) => g.categoryId === c.id).map((g) => ({ id: g.id, name: g.name })),
    items: ingredients.filter((i) => i.categoryId === c.id).map((i) => item(i, { code: i.legacyCode, icon: i.icon, groupId: i.groupId })),
  }));
  const pokes: CatalogList[] = ([["tipo", "Proteínas"], ["base", "Bases"], ["ingrediente", "Ingredientes"]] as const).map(([kind, title]) => ({
    key: `poke-${kind}`, title, scope: { list: "pokeOptions", parent: kind }, items: pokeOptions.filter((o) => o.kind === kind).map((o) => item(o, { color: o.color })),
  }));
  return (
    <CatalogEditor diets={diets} meals={meals} pokes={pokes} categories={categories.map((c) => ({
      id: c.id, name: c.name, state: itemState(c), priceCents: tiers.find((x) => x.categoryId === c.id)?.priceCents ?? null,
      products: { key: `products-${c.id}`, title: c.name, scope: { list: "products", parent: c.id }, items: products.filter((p) => p.categoryId === c.id).map((p) => item(p)) },
    }))} />
  );
}
