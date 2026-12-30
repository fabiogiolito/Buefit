"use server";

import { and, asc, eq, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import * as t from "@/db/schema";
import type { DietInfo } from "@/lib/catalog";
import { lisbonNow } from "@/lib/dates";
import { parseWeekKey, proposeWeek, weekChoices, weekKey } from "@/lib/menu";
import { ActionError, attempt, conflict, dietColumns, lockDiets, PRICE_ERROR, readId, readKeys, readList, type Result } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { publish } from "@/server/cache";

/* Cria um rascunho, em branco ou cópia. Se a semana já tiver menu, não faz nada: quem chama abre o que existe. */
export async function createMenu(week: string, copyFrom: number | null): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const value = typeof week === "string" ? parseWeekKey(week) : null;
    if (!value) throw new ActionError("Semana inválida.");
    const [existing] = await db.select().from(t.weeklyMenus).where(and(eq(t.weeklyMenus.year, value.year), eq(t.weeklyMenus.week, value.week)));
    if (existing) return undefined;
    const today = lisbonNow().date;
    const taken = (await db.select().from(t.weeklyMenus)).map(weekKey);
    if (![proposeWeek(today, taken), ...weekChoices(today)].some((w) => weekKey(w) === week)) throw new ActionError("Só se criam menus da semana atual às 8 seguintes.");
    await db.transaction(async (tx) => {
      const [menu] = await tx.insert(t.weeklyMenus).values(value).onConflictDoNothing().returning();
      if (!menu || copyFrom === null) return;
      const items = await tx.select().from(t.weeklyMenuItems).where(and(eq(t.weeklyMenuItems.menuId, readId(copyFrom)), eq(t.weeklyMenuItems.active, true)));
      if (items.length) await tx.insert(t.weeklyMenuItems).values(items.map(({ categoryId, name, extraCents, violates, unreviewed, position }) =>
        ({ menuId: menu.id, categoryId, name, extraCents, violates, unreviewed, position })));
    });
    publish("menu");
    return undefined;
  });
}

export type MenuItemInput = { id: number | null; categoryId: number; name: string; extraCents: number | null; diets: DietInfo };

/* Grava a lista inteira e, se pedido, publica. Os pratos tirados ficam inativos, porque podem estar em pedidos.
   Os erros vêm com a chave `<índice>.<campo>`. */
export async function saveMenu(menuId: number, version: string, input: MenuItemInput[], knownDiets: string[], publishNow: boolean): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const id = readId(menuId);
    const known = readKeys(knownDiets);
    const fields: Record<string, string> = {};
    const items = (readList(input, 200) as MenuItemInput[]).map((item, i) => {
      const name = typeof item?.name === "string" ? item.name.trim().replace(/\s+/g, " ") : "";
      if (!name) fields[`${i}.name`] = "Escreve o nome ou tira esta linha.";
      else if (name.length > 200) fields[`${i}.name`] = "Máximo de 200 caracteres.";
      const extraCents = item.extraCents;
      if (extraCents === null || !Number.isInteger(extraCents) || extraCents < 0 || extraCents > 1_000_000) fields[`${i}.extraCents`] = PRICE_ERROR;
      return { id: item.id === null ? null : readId(item.id), categoryId: readId(item.categoryId), name, extraCents: extraCents ?? 0, diets: item.diets };
    });
    if (Object.keys(fields).length) throw new ActionError(Object.values(fields)[0], fields);

    await db.transaction(async (tx) => {
      const allDiets = await lockDiets(tx);
      const [menu] = await tx.update(t.weeklyMenus).set({ updatedAt: new Date() })
        .where(and(eq(t.weeklyMenus.id, id), sql`date_trunc('milliseconds', ${t.weeklyMenus.updatedAt}) = ${String(version)}::timestamptz`)).returning();
      if (!menu) throw conflict();
      const categories = await tx.select().from(t.categories);
      const meals = categories.find((c) => c.kind === "semanal");
      if (items.some((item) => !categories.some((c) => c.id === item.categoryId && (c.weekly || c === meals)))) throw new ActionError("Lista inválida.");
      if ((publishNow || menu.status === "publicado") && !items.some((item) => item.categoryId === meals?.id))
        throw new ActionError("Um menu publicado precisa de pelo menos uma marmita.");

      const kept = items.flatMap((item) => (item.id === null ? [] : [item.id]));
      await tx.update(t.weeklyMenuItems).set({ active: false })
        .where(and(eq(t.weeklyMenuItems.menuId, id), kept.length ? notInArray(t.weeklyMenuItems.id, kept) : undefined));
      const positions = new Map<number, number>();
      for (const item of items) {
        const position = positions.get(item.categoryId) ?? 0;
        positions.set(item.categoryId, position + 1);
        const values = { name: item.name, extraCents: item.extraCents, position, active: true, ...dietColumns(item.diets, known, allDiets) };
        if (item.id === null) await tx.insert(t.weeklyMenuItems).values({ menuId: id, categoryId: item.categoryId, ...values });
        else {
          const rows = await tx.update(t.weeklyMenuItems).set(values)
            .where(and(eq(t.weeklyMenuItems.id, item.id), eq(t.weeklyMenuItems.menuId, id), eq(t.weeklyMenuItems.categoryId, item.categoryId))).returning();
          if (!rows.length) throw conflict();
        }
      }
      if (publishNow && menu.status !== "publicado")
        await tx.update(t.weeklyMenus).set({ status: "publicado", publishedAt: new Date() }).where(eq(t.weeklyMenus.id, id));
    });
    publish("menu");
    return undefined;
  });
}

export async function unpublishMenu(menuId: number): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const id = readId(menuId);
    await db.transaction(async (tx) => {
      const published = await tx.select({ id: t.weeklyMenus.id }).from(t.weeklyMenus).where(eq(t.weeklyMenus.status, "publicado")).orderBy(asc(t.weeklyMenus.id)).for("update");
      if (!published.some((m) => m.id === id)) throw conflict();
      if (published.length === 1) throw new ActionError("Este é o único menu publicado. Publica outro antes de retirar este, senão o site fica sem menu.");
      await tx.update(t.weeklyMenus).set({ status: "rascunho" }).where(eq(t.weeklyMenus.id, id));
    });
    publish("menu");
    return undefined;
  });
}
