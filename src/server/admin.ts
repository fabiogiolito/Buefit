import "server-only";
import { asc, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { diets } from "@/db/schema";
import type { DietInfo } from "@/lib/catalog";

/* Base das server actions do admin: validar, gravar e devolver erros que a equipa perceba. */

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string; fields?: Record<string, string> };

/* Erro esperado, para mostrar. `fields` liga a mensagem ao campo. */
export class ActionError extends Error {
  fields?: Record<string, string>;
  constructor(message: string, fields?: Record<string, string>) {
    super(message);
    this.fields = fields;
  }
}

export const conflict = () => new ActionError("Isto foi alterado por outra pessoa. Recarrega para ver a versão atual.");

/* Os erros esperados voltam como resultado; os outros seguem para o registo do servidor. */
export async function attempt<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    if (error instanceof ActionError) return { ok: false, error: error.message, fields: error.fields };
    const code = (error as { cause?: { code?: string } }).cause?.code;
    if (code === "23505") return { ok: false, error: "Já existe um com esse nome.", fields: { name: "Já existe um com esse nome." } };
    if (code === "23P01") return { ok: false, error: "Já há outro menu publicado nesses dias." }; // weekly_menus_no_overlap
    throw error;
  }
}

/* ---- Validação: os argumentos de uma server action vêm do browser e podem ser qualquer coisa. ---- */

export function readText(value: unknown, field: string, message: string, max = 200): string {
  const text = typeof value === "string" ? value.trim().replace(/[^\S\n]+/g, " ") : "";
  if (!text) throw new ActionError(message, { [field]: message });
  if (text.length > max) throw new ActionError(`Máximo de ${max} caracteres.`, { [field]: `Máximo de ${max} caracteres.` });
  return text;
}

export function readInt(value: unknown, field: string, message: string, min = 0, max = 1_000_000): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new ActionError(message, { [field]: message });
  return value;
}
export const PRICE_ERROR = "Escreve um preço, por exemplo 7,60";
export const readCents = (value: unknown, field: string) => readInt(value, field, PRICE_ERROR);
export const readId = (value: unknown) => readInt(value, "id", "Item inválido.", 1, 2_147_483_647);

export function readList(value: unknown, max = 500): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw new ActionError("Pedido inválido.");
  return value;
}
export const readKeys = (value: unknown) => readList(value).map((key) => readText(key, "id", "Pedido inválido."));

/* ---- Dietas ---- */

/* Todas, também as escondidas e arquivadas, para escolher e mostrar no admin. */
export async function readDiets() {
  const rows = await db.select().from(diets).orderBy(asc(diets.position), asc(diets.key));
  return rows.map(({ key, name, type, active, archivedAt }) => ({ key, name, type, active, archived: archivedAt !== null }));
}

/* Criar uma dieta e gravar classificações esperam uma pela outra, para nenhuma dieta nova ficar por marcar. */
export async function lockDiets(tx: Tx): Promise<string[]> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('buefit:dietas'))`);
  return (await tx.select({ key: diets.key }).from(diets)).map((d) => d.key);
}

/* Colunas a gravar. `known` são as dietas que o browser conhecia: o que foi criado depois fica por rever. */
export function dietColumns(value: unknown, known: string[], all: string[]): DietInfo {
  const { violates, unreviewed } = (value ?? {}) as Partial<Record<keyof DietInfo, unknown>>;
  if (violates === null || violates === undefined) return { violates: null, unreviewed: [] };
  const chosen = readKeys(violates).filter((key) => all.includes(key));
  const pending = readKeys(unreviewed);
  return { violates: chosen, unreviewed: all.filter((key) => !chosen.includes(key) && (pending.includes(key) || !known.includes(key))) };
}
