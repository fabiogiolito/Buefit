"use server";

import { eq, max } from "drizzle-orm";
import { db } from "@/db";
import * as t from "@/db/schema";
import { defaultSettings } from "@/db/settings";
import { isHttps, isVideo, mediaError } from "@/lib/catalog";
import { flattenTexts, replaceTexts, type Json } from "@/lib/texts";
import { ActionError, attempt, conflict, readId, readText, type Result } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { publish } from "@/server/cache";
import { readSettingsForEdit, saveSettingsIfUnchanged } from "@/server/settings";
import { isMediaPath, isOptional, notHere } from "./fields";

/* `texts` por caminho completo ('homepage.heroTitle'). Só muda textos que já existem. */
export async function saveTexts(texts: Record<string, string>, versions: Record<string, string>): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const { saved } = await readSettingsForEdit();
    const fields: Record<string, string> = {};
    const byKey: Record<string, Record<string, string>> = {};
    for (const [path, value] of Object.entries(texts ?? {})) {
      const [key, ...rest] = path.split(".");
      if (notHere(path)) throw new ActionError("Campo inválido.");
      const text = String(value).trim();
      const error = !text ? (isOptional(path) ? null : "Este campo não pode ficar vazio.")
        : text.length > 2000 ? "Máximo de 2000 caracteres."
        : isMediaPath(path) ? (path === "seo.shareImageUrl" && isVideo(text) ? "Tem de ser uma imagem." : mediaError(text))
        : path === "contacts.instagramUrl" && !isHttps(text) ? "Usa um endereço começado por https://"
        : null;
      if (error) fields[path] = error;
      (byKey[key] ??= {})[rest.join(".")] = text;
    }
    if (Object.keys(fields).length) throw new ActionError(Object.values(fields)[0], fields);
    await db.transaction(async (tx) => {
      for (const [key, changes] of Object.entries(byKey)) {
        const current = { ...(defaultSettings as Record<string, object>)[key], ...saved[key] } as { [k: string]: Json };
        const known = flattenTexts(current);
        if (Object.keys(changes).some((path) => !Object.hasOwn(known, path))) throw conflict();
        if (!(await saveSettingsIfUnchanged(tx, key, replaceTexts(current, changes), versions?.[key]))) throw conflict();
      }
    });
    publish("site");
    return undefined;
  });
}

export type GalleryInput = { id: number | null; url: string; posterUrl: string; alt: string; linkUrl: string };

export async function saveGalleryItem(input: GalleryInput): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const url = String(input?.url ?? "").trim();
    const posterUrl = isVideo(url) ? String(input.posterUrl ?? "").trim() : "";
    const linkUrl = String(input.linkUrl ?? "").trim();
    const fields: Record<string, string> = {};
    const urlError = url ? mediaError(url) : "Escolhe uma foto ou um vídeo.";
    if (urlError) fields.url = urlError;
    if (isVideo(url)) {
      const posterError = !posterUrl ? "Escolhe a imagem de capa do vídeo." : isVideo(posterUrl) ? "A capa tem de ser uma imagem." : mediaError(posterUrl);
      if (posterError) fields.posterUrl = posterError;
    }
    if (linkUrl && !isHttps(linkUrl)) fields.linkUrl = "O link tem de começar por https://";
    let alt = "";
    try { alt = readText(input.alt, "alt", "Descreve o que se vê, para quem não vê a imagem."); } catch (error) { fields.alt = (error as Error).message; }
    if (Object.keys(fields).length) throw new ActionError(Object.values(fields)[0], fields);

    const values = { url, posterUrl: posterUrl || null, alt, linkUrl: linkUrl || null };
    if (input.id === null) {
      const [{ last }] = await db.select({ last: max(t.galleryItems.position) }).from(t.galleryItems);
      await db.insert(t.galleryItems).values({ ...values, position: (last ?? -1) + 1 });
    } else if (!(await db.update(t.galleryItems).set(values).where(eq(t.galleryItems.id, readId(input.id))).returning()).length)
      throw new ActionError("Este item já não existe. Recarrega a página.");
    publish("site");
    return undefined;
  });
}
