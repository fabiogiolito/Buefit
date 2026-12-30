import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { db } from "@/db";
import { readActiveMenu, readCatalog, readMenuItems, readPublishedMenus } from "@/db/catalog";
import { activeMenu } from "@/lib/menu";
import { tags } from "./cache";

export { readActiveMenu, readCatalog };
export type { ActiveMenu, Catalog } from "@/db/catalog";

/* Leituras da loja: só trazem o que está ativo. O admin lê diretamente da base de dados, sem cache. */

export async function getCatalog() {
  "use cache";
  cacheTag(tags.catalogo);
  cacheLife("hours"); // as gravações do admin invalidam logo; isto cobre alterações feitas por fora
  return readCatalog(db);
}

/* Em cache ficam as datas dos menus e os pratos de cada um, nunca qual deles está no site: isso decide-se em cada
   visita, com a hora real, e o menu troca sozinho no minuto certo. Por isso o resultado nunca fica na página
   pré-gerada: chamar sempre dentro de <Suspense>. */
export async function getActiveMenu() {
  await connection();
  const menu = activeMenu(await publishedMenus(), new Date());
  return menu && { ...menu, items: await menuItems(menu.id) };
}

async function publishedMenus() {
  "use cache";
  cacheTag(tags.menu);
  cacheLife("hours");
  return readPublishedMenus(db);
}

async function menuItems(menuId: number) {
  "use cache";
  cacheTag(tags.menu);
  cacheLife("hours");
  return readMenuItems(db, menuId);
}
