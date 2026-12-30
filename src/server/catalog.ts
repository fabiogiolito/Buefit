import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/db";
import { readActiveMenu, readCatalog } from "@/db/catalog";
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

export async function getActiveMenu() {
  "use cache";
  cacheTag(tags.menu);
  cacheLife("hours");
  return readActiveMenu(db);
}
