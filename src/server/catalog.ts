import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/db";
import { loadCatalog } from "@/db/catalog";
import * as t from "@/db/schema";
import { tags } from "./cache";

/* Leituras da loja: só trazem o que está ativo. O admin lê diretamente da base de dados, sem cache. */

export async function getCatalog() {
  "use cache";
  cacheTag(tags.catalogo);
  cacheLife("hours"); // as gravações do admin invalidam logo; isto cobre alterações feitas por fora

  return loadCatalog(db);
}
export type { Catalog } from "@/db/catalog";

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
  return { id: menu.id, year: menu.year, week: menu.week, items }; // items.categoryId liga a getCatalog().categories
}
export type ActiveMenu = NonNullable<Awaited<ReturnType<typeof getActiveMenu>>>;
