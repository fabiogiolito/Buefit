import "server-only";
import { asc, desc, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { readCatalog, readSettings } from "@/db/catalog";
import { weeklyMenus, zones } from "@/db/schema";
import { lisbonNow } from "@/lib/dates";
import { menuState } from "@/lib/menu";
import { menuItems } from "./actions";

/* O que o formulário precisa do catálogo, só com os campos que mostra. A zona de um pedido antigo
   continua na lista mesmo que já não esteja ativa. */
export async function formOptions(currentZoneId: number | null = null) {
  const [catalog, settings, zoneRows, menus] = await Promise.all([
    readCatalog(db),
    readSettings(db),
    db.select({ id: zones.id, name: zones.name, feeCents: zones.feeCents }).from(zones)
      .where(or(eq(zones.active, true), currentZoneId ? eq(zones.id, currentZoneId) : undefined)).orderBy(asc(zones.position), asc(zones.id)),
    db.select().from(weeklyMenus)
      .where(eq(weeklyMenus.status, "publicado")).orderBy(desc(weeklyMenus.year), desc(weeklyMenus.week)),
  ]);
  const today = lisbonNow().date;
  const live = menus.find((m) => menuState(m, today) === "no-site");
  const firstMenu = live ?? menus[0]; // o que abre na gaveta
  const option = (o: { id: number; name: string; extraCents: number }) => ({ id: o.id, name: o.name, extraCents: o.extraCents });
  return {
    zones: zoneRows,
    sizes: catalog.sizes.map(({ id, code, weightGrams }) => ({ id, code, weightGrams })),
    // Sem preço unitário ativo, a categoria não está à venda.
    categories: catalog.categories.filter((c) => catalog.priceGroups.some((g) => g.categoryId === c.id))
      .map(({ id, kind, name, weekly, products }) => ({ id, kind, name, weekly, products: products.map(option) })),
    priceGroups: catalog.priceGroups,
    ingredientCategories: catalog.ingredientCategories.map(({ id, name, groups, ingredients }) => ({
      id, name, ingredients: ingredients.map((i) => ({ ...option(i), group: groups.find((g) => g.id === i.groupId)?.name })),
    })),
    poke: { types: catalog.poke.types.map(option), bases: catalog.poke.bases.map(option), ingredients: catalog.poke.ingredients.map(option), rules: settings.poke },
    menus: menus.map(({ id, year, week }) => ({ id, year, week, live: id === live?.id })),
    firstMenu: firstMenu ? { id: firstMenu.id, items: await menuItems(firstMenu.id) } : null,
  };
}
export type FormOptions = Awaited<ReturnType<typeof formOptions>>;
