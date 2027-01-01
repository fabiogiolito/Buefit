"use server";

import { and, asc, eq, inArray, isNull, max, notInArray } from "drizzle-orm";
import { db } from "@/db";
import * as t from "@/db/schema";
import { tiersVersion, type Tier } from "@/lib/tiers";
import { ActionError, attempt, conflict, PRICE_ERROR, readCents, readId, readInt, readList, readText, type Result } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { publish } from "@/server/cache";

export type TableInput = { categoryId: number; sizeId: number | null; version: string; tiers: (Omit<Tier, "priceCents"> & { priceCents: number | null })[] };

/* Grava todas as tabelas alteradas, ou nenhuma. Os erros vêm com a chave `<tabela>.<linha>.<campo>`. */
export async function savePriceTables(input: TableInput[]): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const fields: Record<string, string> = {};
    const tables = (readList(input, 100) as TableInput[]).map((table, i) => {
      const seen = new Set<number>();
      const tiers = (readList(table?.tiers, 50) as TableInput["tiers"]).map((tier, j) => {
        const quantity = Number.isInteger(tier?.quantity) && tier.quantity >= 1 && tier.quantity <= 1000 ? tier.quantity : 0;
        if (!quantity) fields[`${i}.${j}.quantity`] = "Escreve um número inteiro a partir de 2.";
        else if (seen.has(quantity)) fields[`${i}.${j}.quantity`] = "Já há uma linha com esta quantidade.";
        seen.add(quantity);
        let priceCents = 0;
        try { priceCents = readCents(tier.priceCents, "price"); } catch { fields[`${i}.${j}.price`] = PRICE_ERROR; }
        return { quantity, priceCents, active: tier.active === true || quantity === 1 };
      });
      if (!seen.has(1)) throw new ActionError("Falta o preço por unidade.");
      return { categoryId: readId(table.categoryId), sizeId: table.sizeId === null ? null : readId(table.sizeId), version: String(table.version), tiers };
    });
    if (Object.keys(fields).length) throw new ActionError(Object.values(fields)[0], fields);

    await db.transaction(async (tx) => {
      // Uma gravação de cada vez por categoria; assim a comparação da versão é segura.
      const ids = [...new Set(tables.map((table) => table.categoryId))];
      const categories = await tx.select().from(t.categories).where(inArray(t.categories.id, ids)).orderBy(asc(t.categories.id)).for("update");
      for (const { categoryId, sizeId, version, tiers } of tables) {
        const category = categories.find((c) => c.id === categoryId);
        const sized = category?.kind === "semanal" || category?.kind === "propria";
        if (!category || category.kind === "poke" || sized !== (sizeId !== null)) throw new ActionError("Tabela inválida. Recarrega a página.");
        const own = and(eq(t.priceTiers.categoryId, categoryId), sizeId === null ? isNull(t.priceTiers.sizeId) : eq(t.priceTiers.sizeId, sizeId));
        const current = await tx.select().from(t.priceTiers).where(own);
        if (tiersVersion(current) !== version) throw conflict();
        await tx.delete(t.priceTiers).where(and(own, notInArray(t.priceTiers.quantity, tiers.map((tier) => tier.quantity))));
        for (const { quantity, ...values } of tiers) {
          if (current.some((row) => row.quantity === quantity)) await tx.update(t.priceTiers).set(values).where(and(own, eq(t.priceTiers.quantity, quantity)));
          else await tx.insert(t.priceTiers).values({ categoryId, sizeId, quantity, ...values });
        }
      }
    });
    publish("catalogo");
    return undefined;
  });
}

/* Um tamanho novo começa escondido, já com o preço de 1 marmita em cada categoria com tamanhos: fica pronto a ativar. */
export async function saveSize(input: { id: number | null; code: string; weightGrams: number | null; prices: Record<number, number | null> }): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const values = {
      code: readText(input?.code, "name", "Escreve um nome, por exemplo XL.", 20),
      weightGrams: readInt(input.weightGrams, "weight", "Escreve o peso em gramas, por exemplo 300.", 1, 10_000),
    };
    if (input.id === null) {
      await db.transaction(async (tx) => {
        const sized = await tx.select({ id: t.categories.id }).from(t.categories).where(inArray(t.categories.kind, ["semanal", "propria"])).orderBy(asc(t.categories.position), asc(t.categories.id));
        const prices = sized.map(({ id }) => ({ categoryId: id, quantity: 1, priceCents: readCents(input.prices?.[id], `price${id}`) }));
        const [{ last }] = await tx.select({ last: max(t.mealSizes.position) }).from(t.mealSizes);
        const [size] = await tx.insert(t.mealSizes).values({ ...values, active: false, position: (last ?? -1) + 1 }).returning({ id: t.mealSizes.id });
        await tx.insert(t.priceTiers).values(prices.map((price) => ({ ...price, sizeId: size.id })));
      });
    } else {
      const rows = await db.update(t.mealSizes).set(values).where(eq(t.mealSizes.id, readId(input.id))).returning();
      if (!rows.length) throw new ActionError("Este tamanho já não existe. Recarrega a página.");
    }
    publish("catalogo");
    return undefined;
  });
}
