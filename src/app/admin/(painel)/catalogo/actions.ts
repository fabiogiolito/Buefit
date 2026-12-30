"use server";

import { and, eq, max, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import * as t from "@/db/schema";
import { nextCode, uniqueSlug, type DietInfo } from "@/lib/catalog";
import { ActionError, attempt, dietColumns, lockDiets, readCents, readId, readKeys, readList, readText, type Result } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { publish } from "@/server/cache";
import { textures } from "./textures";

/* Onde fica o item: categoria de ingredientes, tipo de opção de poke ou categoria de produtos. */
export type Scope = { list: "ingredients" | "products"; parent: number } | { list: "pokeOptions"; parent: "tipo" | "base" | "ingrediente" };
/* Só os campos presentes mudam. id null cria. */
export type ItemPatch = {
  id: number | null;
  name?: string;
  extraCents?: number | null;
  diets?: DietInfo;
  active?: boolean;
  icon?: string | null;
  color?: string | null;
  groupId?: number | null;
};

const NAME_ERROR = "Escreve um nome.";

/* Grava tudo ou nada. Os erros vêm com a chave `<id>.<campo>` ("novo.name" ao criar). */
export async function saveItems(scope: Scope, patches: ItemPatch[], knownDiets: string[]): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const known = readKeys(knownDiets);
    const items = readList(patches) as ItemPatch[];
    if (!["ingredients", "products", "pokeOptions"].includes(scope?.list)) throw new ActionError("Lista inválida.");
    await db.transaction(async (tx) => {
      const allDiets = await lockDiets(tx); // também garante que dois códigos novos não ficam iguais
      const fields: Record<string, string> = {};
      const ready: { id: number | null; values: Record<string, unknown> }[] = [];
      for (const item of items) {
        const id = item.id === null ? null : readId(item.id);
        const values: Record<string, unknown> = {};
        const read = (field: string, work: () => unknown) => {
          try {
            values[field] = work();
          } catch (error) {
            if (!(error instanceof ActionError)) throw error;
            fields[`${id ?? "novo"}.${field}`] = error.message;
          }
        };
        if (item.name !== undefined || id === null) read("name", () => readText(item.name, "name", NAME_ERROR, 120));
        if (item.extraCents !== undefined) read("extraCents", () => readCents(item.extraCents, "extraCents"));
        if (item.active !== undefined) values.active = item.active === true;
        if (item.diets !== undefined) Object.assign(values, dietColumns(item.diets, known, allDiets));
        if (scope.list === "ingredients" && item.icon !== undefined) read("icon", () => {
          if (item.icon !== null && !Object.hasOwn(textures, String(item.icon))) throw new ActionError("Escolhe um ícone da lista.");
          return item.icon;
        });
        if (scope.list === "ingredients" && item.groupId !== undefined) values.groupId = item.groupId === null ? null : await readGroup(tx, item.groupId, scope.parent);
        if (scope.list === "pokeOptions" && item.color !== undefined) read("color", () => {
          if (item.color !== null && !/^#[0-9a-f]{6}$/i.test(String(item.color))) throw new ActionError("Cor inválida.");
          return item.color;
        });
        if (Object.keys(values).length) ready.push({ id, values });
      }
      if (Object.keys(fields).length) throw new ActionError(Object.values(fields)[0], fields);
      for (const { id, values } of ready) await saveItem(tx, scope, id, values);
    });
    publish("catalogo");
    return undefined;
  });
}

async function readGroup(tx: Tx, value: unknown, categoryId: number) {
  const id = readId(value);
  const [group] = await tx.select().from(t.ingredientGroups).where(and(eq(t.ingredientGroups.id, id), eq(t.ingredientGroups.categoryId, readId(categoryId))));
  if (!group) throw new ActionError("Este grupo já não existe. Recarrega a página.");
  return id;
}

async function saveItem(tx: Tx, scope: Scope, id: number | null, values: Record<string, unknown>) {
  const table = { ingredients: t.ingredients, products: t.products, pokeOptions: t.pokeOptions }[scope.list] as typeof t.products;
  if (id !== null) {
    const rows = await tx.update(table).set(values).where(eq(table.id, id)).returning({ id: table.id });
    if (!rows.length) throw new ActionError("Um dos itens já não existe. Recarrega a página.");
    return;
  }
  const [{ last }] = await tx.select({ last: max(table.position) }).from(table);
  const base = { ...values, name: values.name as string, position: (last ?? -1) + 1 };
  if (scope.list === "pokeOptions") {
    if (!["tipo", "base", "ingrediente"].includes(scope.parent)) throw new ActionError("Lista inválida.");
    await tx.insert(t.pokeOptions).values({ ...base, kind: scope.parent });
  } else if (scope.list === "products") {
    const [category] = await tx.select().from(t.categories).where(and(eq(t.categories.id, readId(scope.parent)), eq(t.categories.kind, "simples"), eq(t.categories.weekly, false)));
    if (!category) throw new ActionError("Esta categoria já não existe. Recarrega a página.");
    await tx.insert(t.products).values({ ...base, categoryId: category.id });
  } else {
    const [category] = await tx.select().from(t.ingredientCategories).where(eq(t.ingredientCategories.id, readId(scope.parent)));
    if (!category) throw new ActionError("Esta categoria já não existe. Recarrega a página.");
    const codes = await tx.select({ code: t.ingredients.legacyCode }).from(t.ingredients);
    await tx.insert(t.ingredients).values({ ...base, categoryId: category.id, legacyCode: nextCode(category.code, codes.map((c) => c.code)) });
  }
}

export async function saveGroup(categoryId: number, id: number | null, name: string): Promise<Result<number>> {
  await requireUser();
  return attempt(async () => {
    const value = readText(name, "name", NAME_ERROR, 80);
    const parent = readId(categoryId);
    const [row] = id === null
      ? await db.insert(t.ingredientGroups).values({ categoryId: parent, name: value, position: sql`(select coalesce(max(position), -1) + 1 from ${t.ingredientGroups})` }).returning()
      : await db.update(t.ingredientGroups).set({ name: value }).where(and(eq(t.ingredientGroups.id, readId(id)), eq(t.ingredientGroups.categoryId, parent))).returning();
    if (!row) throw new ActionError("Este grupo já não existe. Recarrega a página.");
    publish("catalogo");
    return row.id;
  });
}

/* Categoria simples: o nome e o preço por unidade, que é o patamar 1 da sua tabela em /admin/precos. */
export async function saveCategory(input: { id: number | null; name: string; priceCents: number | null }): Promise<Result<number>> {
  await requireUser();
  return attempt(async () => {
    const name = readText(input?.name, "name", NAME_ERROR, 60);
    const priceCents = readCents(input.priceCents, "price");
    const id = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('buefit:categorias'))`);
      const all = await tx.select().from(t.categories);
      if (all.some((c) => c.id !== input.id && c.name.toLowerCase() === name.toLowerCase())) throw new ActionError("Já existe uma categoria com esse nome.", { name: "Já existe uma categoria com esse nome." });
      let categoryId: number;
      if (input.id === null) {
        const [row] = await tx.insert(t.categories).values({
          name, kind: "simples", slug: uniqueSlug(name, all.map((c) => c.slug)), position: Math.max(-1, ...all.map((c) => c.position)) + 1,
        }).returning();
        categoryId = row.id;
      } else {
        const existing = all.find((c) => c.id === input.id && c.kind === "simples" && !c.weekly);
        if (!existing) throw new ActionError("Esta categoria já não existe. Recarrega a página.");
        await tx.update(t.categories).set({ name }).where(eq(t.categories.id, existing.id));
        categoryId = existing.id;
      }
      await tx.insert(t.priceTiers).values({ categoryId, quantity: 1, priceCents, active: true }).onConflictDoUpdate({
        target: [t.priceTiers.categoryId, t.priceTiers.quantity], targetWhere: sql`size_id is null`, set: { priceCents, active: true },
      });
      return categoryId;
    });
    publish("catalogo");
    return id;
  });
}
