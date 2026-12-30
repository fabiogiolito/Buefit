"use server";

import { and, asc, eq, inArray } from "drizzle-orm";
import { db, type Tx } from "@/db";
import * as t from "@/db/schema";
import { ActionError, attempt, readKeys, type Result } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { publish, type tags } from "@/server/cache";

/* Ligar, esconder, arquivar e reordenar: igual em todas as listas do admin. */

export type ListName = "ingredients" | "ingredientGroups" | "pokeOptions" | "products" | "categories" | "mealSizes" | "zones" | "diets" | "paymentMethods" | "galleryItems";
export type ItemState = "ativo" | "escondido" | "arquivado";

type Table = typeof t.zones; // todas têm estas colunas: id, position, active, archivedAt
const lists: Record<ListName, { table: unknown; area: keyof typeof tags; last?: string }> = {
  ingredients: { table: t.ingredients, area: "catalogo" },
  ingredientGroups: { table: t.ingredientGroups, area: "catalogo" },
  pokeOptions: { table: t.pokeOptions, area: "catalogo" },
  products: { table: t.products, area: "catalogo" },
  categories: { table: t.categories, area: "catalogo" },
  mealSizes: { table: t.mealSizes, area: "catalogo", last: "Este é o único tamanho ativo. Ativa outro antes de esconder este, senão não há marmitas à venda." },
  zones: { table: t.zones, area: "loja", last: "Esta é a única zona ativa. Ativa outra antes de esconder esta, senão ninguém consegue encomendar." },
  diets: { table: t.diets, area: "catalogo" },
  paymentMethods: { table: t.paymentMethods, area: "loja", last: "Este é o único método de pagamento ativo. Ativa outro antes de esconder este." },
  galleryItems: { table: t.galleryItems, area: "site" },
};

function find(list: ListName) {
  if (!Object.hasOwn(lists, list)) throw new ActionError("Lista inválida.");
  const { table, ...rest } = lists[list];
  // As dietas têm chave de texto em vez de número.
  const id = (list === "diets" ? t.diets.key : (table as Table).id) as Table["id"];
  return { table: table as Table, id, toId: (value: string) => (list === "diets" ? value : Number(value)) as number, ...rest };
}

export async function setItemState(list: ListName, id: string, state: ItemState): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const { table, id: idColumn, toId, area, last } = find(list);
    if (list === "ingredientGroups" || !["ativo", "escondido", "arquivado"].includes(state)) throw new ActionError("Estado inválido.");
    const [key] = readKeys([id]).map(toId);
    await db.transaction(async (tx) => {
      if (list === "mealSizes" && state === "ativo") await requireSizePrices(tx, key);
      if (last && state !== "ativo") {
        // Bloqueia as linhas ativas: duas pessoas não conseguem esconder as duas últimas ao mesmo tempo.
        const active = await tx.select({ id: idColumn }).from(table).where(eq(table.active, true)).orderBy(asc(idColumn)).for("update");
        if (active.length === 1 && active[0].id === key) throw new ActionError(last);
      }
      const rows = await tx.update(table).set({ active: state === "ativo", archivedAt: state === "arquivado" ? new Date() : null }).where(eq(idColumn, key)).returning({ id: idColumn });
      if (!rows.length) throw new ActionError("Este item já não existe. Recarrega a página.");
    });
    publish(area);
    return undefined;
  });
}

async function requireSizePrices(tx: Tx, sizeId: number) {
  const missing = await tx.select({ name: t.categories.name, tier: t.priceTiers.id }).from(t.categories)
    .leftJoin(t.priceTiers, and(eq(t.priceTiers.categoryId, t.categories.id), eq(t.priceTiers.sizeId, sizeId), eq(t.priceTiers.quantity, 1), eq(t.priceTiers.active, true)))
    .where(inArray(t.categories.kind, ["semanal", "propria"]));
  const names = missing.filter((m) => m.tier === null).map((m) => m.name);
  if (names.length) throw new ActionError(`Antes de ativar este tamanho, grava o preço por unidade em: ${names.join(" e ")}.`);
}

/* `ids` pela ordem nova. Usa as posições que estes itens já ocupavam, por isso não mexe nos que não vieram. */
export async function reorderItems(list: ListName, ids: string[]): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const { table, id: idColumn, toId, area } = find(list);
    const keys = [...new Set(readKeys(ids).map(toId))];
    await db.transaction(async (tx) => {
      const rows = await tx.select({ id: idColumn, position: table.position }).from(table).where(inArray(idColumn, keys)).orderBy(asc(table.position), asc(idColumn)).for("update");
      const existing = new Set(rows.map((r) => r.id));
      let position = -1;
      const slots = rows.map((r) => (position = Math.max(position + 1, r.position)));
      for (const [i, key] of keys.filter((k) => existing.has(k)).entries()) await tx.update(table).set({ position: slots[i] }).where(eq(idColumn, key));
    });
    publish(area);
    return undefined;
  });
}
