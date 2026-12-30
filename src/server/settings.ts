import "server-only";
import { asc, eq } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { db, type Db, type Tx } from "@/db";
import * as t from "@/db/schema";
import { defaultSettings, type Settings, type SettingsKey } from "@/db/settings";
import { requireUser } from "./auth";
import { publish, tags } from "./cache";

export async function getSettings(): Promise<Settings> {
  "use cache";
  cacheTag(tags.site);
  cacheLife("hours");
  return readSettings(db);
}

/* Sem cache, para gravar um pedido. */
export async function readSettings(source: Db | Tx): Promise<Settings> {
  const saved = Object.fromEntries((await source.select().from(t.settings)).map((row) => [row.key, row.value]));
  return Object.fromEntries(Object.entries(defaultSettings).map(([key, initial]) => [key, { ...initial, ...saved[key] }])) as Settings;
}

/* Grava uma chave inteira e publica. Só em server actions; valida os campos antes de chamar. */
export async function saveSettings<K extends SettingsKey>(key: K, value: Settings[K]) {
  await requireUser();
  await db.insert(t.settings).values({ key, value }).onConflictDoUpdate({ target: t.settings.key, set: { value, updatedAt: new Date() } });
  publish("site");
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
  return db.select().from(t.paymentMethods).where(eq(t.paymentMethods.active, true)).orderBy(asc(t.paymentMethods.position), asc(t.paymentMethods.id));
}
