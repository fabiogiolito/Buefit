import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { galleryItems } from "@/db/schema";
import { defaultSettings } from "@/db/settings";
import { flattenTexts, type Json } from "@/lib/texts";
import { requireUser } from "@/server/auth";
import { readSettingsForEdit } from "@/server/settings";
import { itemState } from "../components/state";
import { otherFields, notHere } from "./fields";
import { SiteEditor } from "./site-editor";

export const metadata: Metadata = { title: "Site" };

export default async function Page() {
  await requireUser();
  const [{ saved, versions }, gallery] = await Promise.all([readSettingsForEdit(), db.select().from(galleryItems).orderBy(asc(galleryItems.position), asc(galleryItems.id))]);
  const defaults: Record<string, object> = defaultSettings;
  const keys = [...new Set([...Object.keys(defaults), ...Object.keys(saved)])].filter((key) => key !== "messages" && key !== "poke");
  const texts = Object.fromEntries(Object.entries(flattenTexts(Object.fromEntries(keys.map((key) => [key, { ...defaults[key], ...saved[key] } as Json])))).filter(([path]) => !notHere(path)));
  return (
    <SiteEditor texts={texts} versions={Object.fromEntries(keys.map((key) => [key, versions[key] ?? ""]))} others={otherFields(Object.keys(texts))} canUpload={!!process.env.BLOB_READ_WRITE_TOKEN}
      gallery={gallery.map((g) => ({ id: g.id, url: g.url, posterUrl: g.posterUrl ?? "", alt: g.alt, linkUrl: g.linkUrl ?? "", state: itemState(g) }))} />
  );
}
