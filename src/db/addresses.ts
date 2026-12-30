/* Moradas dos clientes. A primeira fica como padrão, e ao remover a padrão passa a ser a mais antiga das que ficam.
   A sessão verifica-se em quem chama; aqui garante-se que só se mexe nas moradas do cliente indicado. */
import { and, asc, desc, eq, ne } from "drizzle-orm";
import { lockCustomers } from "./customers.ts";
import type { Db, Tx } from "./index.ts";
import * as t from "./schema.ts";

const a = t.customerAddresses;
export const MAX_ADDRESSES = 10;

export type AddressEdit = { address: string; zoneId: number | null };
export type AddressResult = { ok: true; id: string } | { ok: false; reason: "missing" | "limite" | "repetida" };

/* A padrão primeiro, depois as mais antigas. */
export const listAddresses = (db: Db | Tx, customerId: number) =>
  db.select({ id: a.id, address: a.address, zoneId: a.zoneId, isDefault: a.isDefault }).from(a)
    .where(eq(a.customerId, customerId)).orderBy(desc(a.isDefault), asc(a.createdAt), asc(a.id));
export type CustomerAddress = Awaited<ReturnType<typeof listAddresses>>[number];

const plain = (address: string) => address.trim().replace(/\s+/g, " ").toLowerCase();
const isSame = (one: { address: string }, other: { address: string }) => plain(one.address) === plain(other.address);

/* Uma mudança de cada vez por cliente. Como em quem junta ou apaga clientes, o fecho geral vem antes da linha.
   `no key update`: não trava quem está a gravar um pedido deste cliente. null = o cliente já não existe. */
async function lockedAddresses(tx: Tx, customerId: number): Promise<CustomerAddress[] | null> {
  await lockCustomers(tx, "partilhado");
  const [customer] = await tx.select({ mergedIntoId: t.customers.mergedIntoId }).from(t.customers).where(eq(t.customers.id, customerId)).for("no key update");
  return customer && !customer.mergedIntoId ? listAddresses(tx, customerId) : null;
}

/* `id` null cria uma. Uma linha que só tinha a zona é aproveitada. */
export async function saveAddress(tx: Tx, customerId: number, id: string | null, edit: AddressEdit): Promise<AddressResult> {
  const rows = await lockedAddresses(tx, customerId);
  if (!rows || (id && !rows.some((r) => r.id === id))) return { ok: false, reason: "missing" };
  const target = id ?? rows.find((r) => !r.address)?.id;
  if (rows.some((r) => r.id !== target && isSame(r, edit))) return { ok: false, reason: "repetida" };
  if (target) {
    await tx.update(a).set(edit).where(and(eq(a.id, target), eq(a.customerId, customerId)));
    return { ok: true, id: target };
  }
  if (rows.length >= MAX_ADDRESSES) return { ok: false, reason: "limite" };
  const [created] = await tx.insert(a).values({ ...edit, customerId, isDefault: !rows.length }).returning({ id: a.id });
  return { ok: true, id: created.id };
}

/* A morada de um pedido: guarda-se se for nova e couber. `onlyFirst`: só se o cliente ainda não tiver nenhuma. */
export async function rememberAddress(tx: Tx, customerId: number, edit: AddressEdit, onlyFirst = false) {
  const rows = await lockedAddresses(tx, customerId);
  if (!rows || (onlyFirst && rows.some((r) => r.address)) || !(edit.address || (edit.zoneId && !rows.length))) return;
  const same = rows.find((r) => isSame(r, edit));
  if (!same) await saveAddress(tx, customerId, null, edit);
  else if (!same.zoneId) await tx.update(a).set({ zoneId: edit.zoneId }).where(eq(a.id, same.id));
}

export async function setDefaultAddress(tx: Tx, customerId: number, id: string): Promise<boolean> {
  const rows = await lockedAddresses(tx, customerId);
  if (!rows?.some((r) => r.id === id)) return false;
  await tx.update(a).set({ isDefault: false }).where(and(eq(a.customerId, customerId), eq(a.isDefault, true), ne(a.id, id)));
  await tx.update(a).set({ isDefault: true }).where(eq(a.id, id));
  return true;
}

export async function removeAddress(tx: Tx, customerId: number, id: string): Promise<boolean> {
  const rows = await lockedAddresses(tx, customerId);
  const row = rows?.find((r) => r.id === id);
  if (!rows || !row) return false;
  await tx.delete(a).where(eq(a.id, id));
  const next = rows.find((r) => r.id !== id);
  if (row.isDefault && next) await tx.update(a).set({ isDefault: true }).where(eq(a.id, next.id));
  return true;
}

/* Ao juntar dois registos: as de `removeId` passam para `keepId`, sem repetir. A padrão é a de quem fica. Aqui o limite não conta,
   para não se perder nenhuma. Quem chama já bloqueou os dois. */
export async function mergeAddresses(tx: Tx, keepId: number, removeId: number) {
  const read = (id: number) => tx.select().from(a).where(eq(a.customerId, id)).orderBy(desc(a.isDefault), asc(a.createdAt), asc(a.id));
  const kept: (typeof a.$inferSelect)[] = [];
  for (const row of [...await read(keepId), ...await read(removeId)]) {
    const same = kept.find((k) => isSame(k, row));
    if (same) same.zoneId ??= row.zoneId;
    else kept.push(row);
  }
  const full = kept.filter((k) => k.address);
  const rows = (full.length ? full : kept).map((row, i) => ({ ...row, customerId: keepId, isDefault: i === 0 }));
  for (const id of [keepId, removeId]) await tx.delete(a).where(eq(a.customerId, id));
  if (rows.length) await tx.insert(a).values(rows);
}
