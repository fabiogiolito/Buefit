/* Lista de compras da equipa. A sessão verifica-se em quem chama. Riscar, limpar e apagar podem repetir-se:
   duas pessoas a fazer o mesmo ao mesmo tempo não é um erro. */
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db, Tx } from "./index.ts";
import { shoppingItems as items, users } from "./schema.ts";

/* Por comprar: os mais recentes primeiro. Comprados: o último a ser riscado primeiro. */
export async function readShopping(db: Db | Tx) {
  const list = await db.select({ id: items.id, text: items.text, deliveryDate: items.deliveryDate, done: sql<boolean>`${items.doneAt} is not null`, doneBy: users.name })
    .from(items).leftJoin(users, eq(users.id, items.doneBy)).where(isNull(items.clearedAt)).orderBy(sql`${items.doneAt} desc nulls first`, desc(items.id));
  /* Textos já usados, para sugerir: uma vez cada um, os mais recentes primeiro. */
  const used = await db.select({ text: sql<string>`(array_agg(${items.text} order by ${items.id} desc))[1]` })
    .from(items).groupBy(sql`lower(${items.text})`).orderBy(desc(sql`max(${items.id})`)).limit(500);
  return { items: list, used: used.map((u) => u.text) };
}

/* Ao contrário, para as linhas coladas aparecerem pela ordem em que foram escritas. */
export const addShopping = (db: Db | Tx, texts: string[], deliveryDate: string | null) => db.insert(items).values(texts.toReversed().map((text) => ({ text, deliveryDate })));

/* Riscar o que já está riscado mantém quem riscou primeiro. Repor um item que outra pessoa limpou volta a pô-lo na lista. */
export async function setShoppingDone(db: Db | Tx, id: number, done: boolean, userId: number) {
  if (done) await db.update(items).set({ doneAt: new Date(), doneBy: userId }).where(and(eq(items.id, id), isNull(items.doneAt)));
  else await db.update(items).set({ doneAt: null, doneBy: null, clearedAt: null }).where(eq(items.id, id));
}

export type ShoppingEdit = { text: string; deliveryDate: string | null };

/* false: o texto ou o dia já não são os que a pessoa tinha à frente, ou o item foi apagado. */
export async function editShopping(db: Db | Tx, id: number, next: ShoppingEdit, previous: ShoppingEdit): Promise<boolean> {
  return (await db.update(items).set({ text: next.text, deliveryDate: next.deliveryDate })
    .where(and(eq(items.id, id), eq(items.text, previous.text), sql`${items.deliveryDate} is not distinct from ${previous.deliveryDate}`)).returning({ id: items.id })).length > 0;
}

export const removeShopping = (db: Db | Tx, id: number) => db.delete(items).where(eq(items.id, id));

/* Só os que a pessoa viu e que continuam riscados. Ficam guardados para as sugestões. */
export const clearShopping = (db: Db | Tx, ids: number[]) =>
  db.update(items).set({ clearedAt: new Date() }).where(and(inArray(items.id, ids), isNotNull(items.doneAt), isNull(items.clearedAt)));
