import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { db } from "@/db";
import { readActiveMenu, readCatalog } from "@/db/catalog";
import { lisbonNow } from "@/lib/dates";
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

/* A data lê-se em cada visita e faz parte da chave da cache: à meia-noite de Lisboa a chave é outra e o menu
   troca sozinho. Por isso o resultado nunca fica na página pré-gerada: chamar sempre dentro de <Suspense>. */
export async function getActiveMenu() {
  await connection();
  return menuOn(lisbonNow().date);
}

async function menuOn(today: string) {
  "use cache";
  cacheTag(tags.menu);
  cacheLife("hours");
  return readActiveMenu(db, today);
}
