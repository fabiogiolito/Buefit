"use server";

import { refresh } from "next/cache";
import { db } from "@/db";
import { addShopping, clearShopping, editShopping, removeShopping, setShoppingDone, type ShoppingEdit } from "@/db/shopping";
import { isDay } from "@/lib/dates";
import { itemLines } from "@/lib/shopping";
import { ActionError, attempt, readId, readList, readText, type Result } from "@/server/admin";
import { requireUser } from "@/server/auth";

/* A lista não está em cache nem aparece na loja: refresh() chega, não há publish(). */

const MAX_LINES = 200;
const EMPTY = "Escreve o que falta comprar.";

/* null = 'Sem dia' */
function readDelivery(date: unknown): string | null {
  if (date !== null && !isDay(date)) throw new ActionError("Dia de entrega inválido.");
  return date;
}

async function change(work: (userId: number) => Promise<unknown>): Promise<Result> {
  const user = await requireUser();
  const result = await attempt(async () => { await work(user.id); return undefined; });
  refresh(); // também quando é recusado: mostra o que outra pessoa mudou
  return result;
}

export async function addItems(text: string, date: string | null) {
  return change(async () => {
    const lines = typeof text === "string" ? itemLines(text) : [];
    if (!lines.length) throw new ActionError(EMPTY);
    if (lines.length > MAX_LINES) throw new ActionError(`Máximo de ${MAX_LINES} itens de cada vez.`);
    await addShopping(db, lines.map((line) => readText(line, "text", EMPTY)), readDelivery(date));
  });
}

export async function setDone(id: number, done: boolean) {
  return change(async (userId) => {
    if (typeof done !== "boolean") throw new ActionError("Pedido inválido.");
    await setShoppingDone(db, readId(id), done, userId);
  });
}

export async function editItem(id: number, next: ShoppingEdit, previous: ShoppingEdit) {
  return change(async () => {
    const text = readText(itemLines(String(next?.text)).join(" "), "text", EMPTY);
    if (!(await editShopping(db, readId(id), { text, deliveryDate: readDelivery(next.deliveryDate) }, { text: String(previous?.text), deliveryDate: readDelivery(previous?.deliveryDate) })))
      throw new ActionError("Outra pessoa mudou este item entretanto. Fecha para ver como está.");
  });
}

export async function removeItem(id: number) {
  return change(() => removeShopping(db, readId(id)));
}

export async function clearDone(ids: number[]) {
  return change(async () => {
    const seen = readList(ids, 10_000).map(readId);
    if (seen.length) await clearShopping(db, seen);
  });
}

/* Ler outra vez a lista. É uma action, e não router.refresh(), porque sem rede esse troca a página pelo erro do browser. */
export async function reloadList() {
  return change(async () => {});
}
