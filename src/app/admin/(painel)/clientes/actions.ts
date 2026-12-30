"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/db";
import { eraseCustomer, mergeCustomers, updateCustomer } from "@/db/customers";
import { zones } from "@/db/schema";
import { normalizePhone } from "@/lib/phone";
import { ActionError, attempt, conflict, readId, readInt, type Result } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { publish } from "@/server/cache";
import { saveSettingsIfUnchanged } from "@/server/settings";

const GONE = "Este cliente já não existe. Recarrega a página.";

/* Texto opcional: vazio grava-se como null. */
function optional(value: unknown, field: string, max: number): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length > max || text.includes("\0")) throw new ActionError(`Máximo de ${max} caracteres.`, { [field]: `Máximo de ${max} caracteres.` });
  return text || null;
}

export type CustomerForm = { name: string; phone: string; address: string; zoneId: string; notes: string };
/* `other`: o telemóvel já é deste cliente. Nada foi gravado, e o ecrã propõe juntar os dois. */
export type SavedCustomer = { other: { id: number; name: string | null } | null };

export async function saveCustomer(id: number, version: string, input: CustomerForm): Promise<Result<SavedCustomer>> {
  await requireUser();
  return attempt(async () => {
    const phone = normalizePhone(String(input?.phone ?? "").slice(0, 40));
    if (!phone) throw new ActionError("Número inválido.", { phone: "Número inválido. Fora de Portugal, começa pelo indicativo." });
    const zoneId = input.zoneId ? readInt(Number(input.zoneId), "zoneId", "Escolhe uma zona da lista.", 1, 2 ** 31 - 1) : null;
    if (zoneId && !(await db.$count(zones, eq(zones.id, zoneId)))) throw new ActionError("Escolhe uma zona da lista.", { zoneId: "Escolhe uma zona da lista." });
    const edit = { name: optional(input.name, "name", 120), phone, address: optional(input.address, "address", 500), zoneId, notes: optional(input.notes, "notes", 10_000) };
    const result = await db.transaction((tx) => updateCustomer(tx, readId(id), String(version), edit));
    if (!result.ok) {
      if (result.reason === "phone") return { other: result.other };
      throw result.reason === "conflict" ? conflict() : new ActionError(GONE);
    }
    refresh();
    return { other: null };
  });
}

export async function merge(keepId: number, removeId: number): Promise<Result<{ moved: number }>> {
  await requireUser();
  return attempt(async () => {
    const moved = await db.transaction((tx) => mergeCustomers(tx, readId(keepId), readId(removeId)));
    if (moved === null) throw new ActionError("Um destes registos já foi junto a outro ou apagado. Recarrega a página.");
    return { moved };
  });
}

export async function erase(id: number, typed: string): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    if (typed !== "APAGAR") throw new ActionError("Escreve APAGAR para confirmar.", { typed: "Escreve APAGAR para confirmar." });
    const result = await db.transaction((tx) => eraseCustomer(tx, readId(id)));
    if (!result.ok) throw new ActionError(result.reason === "missing" ? GONE : "Este cliente tem pedidos por entregar. Entrega-os ou arquiva-os primeiro.");
    return undefined;
  });
}

export async function saveInactiveDays(days: number, version: string | undefined): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const inactiveDays = readInt(days, "days", "Escreve um número de dias entre 1 e 999.", 1, 999);
    if (!(await db.transaction((tx) => saveSettingsIfUnchanged(tx, "customers", { inactiveDays }, version)))) throw conflict();
    publish("site");
    return undefined;
  });
}
