import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { db, type Db, type Tx } from "@/db";
import { readSettings } from "@/db/catalog";
import * as t from "@/db/schema";
import type { Settings } from "@/db/settings";
import { tags } from "./cache";

export async function getSettings(): Promise<Settings> {
  "use cache";
  cacheTag(tags.site);
  cacheLife("hours");
  return readSettings(db);
}

export { readSettings };

/* Para o admin: sem cache, com a versão de cada chave (para detetar gravações de outra pessoa). */
export async function readSettingsForEdit() {
  const rows = await db.select().from(t.settings);
  return {
    saved: Object.fromEntries(rows.map((row) => [row.key, row.value])),
    versions: Object.fromEntries(rows.map((row) => [row.key, row.updatedAt.toISOString()])),
  };
}

/* Grava só se ninguém gravou entretanto. false = conflito. Quem chama verifica a sessão, valida e publica. */
export async function saveSettingsIfUnchanged(tx: Tx, key: string, value: Record<string, unknown>, version: string | undefined): Promise<boolean> {
  const rows = version
    ? await tx.update(t.settings).set({ value, updatedAt: new Date() })
        // O Postgres guarda microssegundos e o JavaScript só milissegundos.
        .where(and(eq(t.settings.key, key), sql`date_trunc('milliseconds', ${t.settings.updatedAt}) = ${version}::timestamptz`)).returning()
    : await tx.insert(t.settings).values({ key, value }).onConflictDoNothing().returning();
  return rows.length > 0;
}

export async function getGallery() {
  "use cache";
  cacheTag(tags.site);
  cacheLife("hours");
  return db.select().from(t.galleryItems).where(eq(t.galleryItems.active, true)).orderBy(asc(t.galleryItems.position), asc(t.galleryItems.id));
}

export async function getZones() {
  "use cache";
  cacheTag(tags.loja);
  cacheLife("hours");
  return readZones(db);
}

export async function readZones(source: Db | Tx) {
  return source.select().from(t.zones).where(eq(t.zones.active, true)).orderBy(asc(t.zones.position), asc(t.zones.id));
}

export async function getPaymentMethods() {
  "use cache";
  cacheTag(tags.loja);
  cacheLife("hours");
  return readPaymentMethods(db);
}

export async function readPaymentMethods(source: Db | Tx) {
  return source.select().from(t.paymentMethods).where(eq(t.paymentMethods.active, true)).orderBy(asc(t.paymentMethods.position), asc(t.paymentMethods.id));
}
