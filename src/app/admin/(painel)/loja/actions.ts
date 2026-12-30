"use server";

import { and, eq, inArray, isNotNull, max, sql } from "drizzle-orm";
import { db } from "@/db";
import * as t from "@/db/schema";
import { defaultSettings, type Settings } from "@/db/settings";
import { answerDiet, uniqueSlug } from "@/lib/catalog";
import { templateError } from "@/lib/messages";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { ActionError, attempt, conflict, lockDiets, readCents, readId, readInt, readList, readText, type Result } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { publish } from "@/server/cache";
import { readSettingsForEdit, saveSettingsIfUnchanged } from "@/server/settings";

const GONE = "Este item já não existe. Recarrega a página.";

export async function saveZone(input: { id: number | null; name: string; feeCents: number | null }): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const values = { name: readText(input?.name, "name", "Escreve o nome da zona.", 80), feeCents: readCents(input.feeCents, "fee") };
    if (input.id === null) {
      const [{ last }] = await db.select({ last: max(t.zones.position) }).from(t.zones);
      await db.insert(t.zones).values({ ...values, position: (last ?? -1) + 1 });
    } else if (!(await db.update(t.zones).set(values).where(eq(t.zones.id, readId(input.id))).returning()).length) throw new ActionError(GONE);
    publish("loja");
    return undefined;
  });
}

export async function savePaymentMethod(input: { id: number | null; name: string }): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const name = readText(input?.name, "name", "Escreve o nome do método.", 60);
    if (input.id === null) {
      const [{ last }] = await db.select({ last: max(t.paymentMethods.position) }).from(t.paymentMethods);
      await db.insert(t.paymentMethods).values({ name, position: (last ?? -1) + 1 });
    } else if (!(await db.update(t.paymentMethods).set({ name }).where(eq(t.paymentMethods.id, readId(input.id))).returning()).length) throw new ActionError(GONE);
    publish("loja");
    return undefined;
  });
}

const classified = { ingredients: t.ingredients, pokeOptions: t.pokeOptions, products: t.products, weeklyMenuItems: t.weeklyMenuItems };
export type ClassifiedList = keyof typeof classified;

/* Uma dieta nova começa escondida e fica por rever em tudo o que já estava classificado. */
export async function saveDiet(input: { key: string | null; name: string; type: "alergeneo" | "dieta" }): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const name = readText(input?.name, "name", "Escreve o nome, por exemplo Sem sésamo.", 60);
    if (input.type !== "alergeneo" && input.type !== "dieta") throw new ActionError("Escolhe o grupo.", { type: "Escolhe o grupo." });
    await db.transaction(async (tx) => {
      const keys = await lockDiets(tx);
      const all = await tx.select().from(t.diets);
      if (all.some((d) => d.key !== input.key && d.name.toLowerCase() === name.toLowerCase())) throw new ActionError("Já existe uma dieta com esse nome.", { name: "Já existe uma dieta com esse nome." });
      if (input.key !== null) {
        if (!(await tx.update(t.diets).set({ name, type: input.type }).where(eq(t.diets.key, String(input.key))).returning()).length) throw new ActionError(GONE);
        return;
      }
      const key = uniqueSlug(name.replace(/^sem\s+/i, ""), keys);
      await tx.insert(t.diets).values({ key, name, type: input.type, active: false, position: Math.max(-1, ...all.map((d) => d.position)) + 1 });
      for (const table of Object.values(classified) as (typeof t.products)[])
        await tx.update(table).set({ unreviewed: sql`array_append(${table.unreviewed}, ${key})` }).where(isNotNull(table.violates));
    });
    publish("catalogo", "menu");
    return undefined;
  });
}

export type DietAnswer = { list: ClassifiedList; id: number; suitable: boolean };

/* Responde a uma só dieta em vários itens; as outras dietas de cada item não mudam. */
export async function classifyDiet(diet: string, answers: DietAnswer[]): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const list = readList(answers, 1000) as DietAnswer[];
    await db.transaction(async (tx) => {
      const all = await lockDiets(tx);
      if (!all.includes(diet)) throw new ActionError(GONE);
      const menus = new Set<number>();
      for (const answer of list) {
        if (!Object.hasOwn(classified, answer?.list)) throw new ActionError("Lista inválida.");
        const table = classified[answer.list] as typeof t.products;
        const [row] = await tx.select().from(table).where(eq(table.id, readId(answer.id))).for("update");
        if (!row) throw new ActionError(GONE);
        if (answer.list === "weeklyMenuItems") menus.add((row as unknown as typeof t.weeklyMenuItems.$inferSelect).menuId);
        await tx.update(table).set(answerDiet(row, diet, answer.suitable === true, all)).where(eq(table.id, row.id));
      }
      // Quem tiver um destes menus aberto recebe o aviso de conflito em vez de gravar por cima.
      if (menus.size) await tx.update(t.weeklyMenus).set({ updatedAt: new Date() }).where(inArray(t.weeklyMenus.id, [...menus]));
    });
    publish("catalogo", "menu");
    return undefined;
  });
}

export type ShopForm = {
  poke?: { baseCents: number | null; includedIngredients: number | null; extraIngredientCents: number | null };
  whatsapp?: string;
  messages?: Record<string, string>;
  notices?: Settings["notices"];
  login?: { mode: Settings["login"]["mode"]; dailyCodes: number | null; countries: string }; // indicativos separados por vírgulas
};

/* Só vêm as partes que mudaram. Grava tudo ou nada. */
export async function saveShopSettings(input: ShopForm, versions: Record<string, string>): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const { saved } = await readSettingsForEdit();
    const current = <K extends keyof Settings>(key: K) => ({ ...defaultSettings[key], ...saved[key] }) as Settings[K];
    const changes: Record<string, Record<string, unknown>> = {};
    const fields: Record<string, string> = {};
    let baseCents: number | null = null;

    if (input?.poke) {
      baseCents = readCents(input.poke.baseCents, "pokeBase");
      changes.poke = {
        ...current("poke"),
        includedIngredients: readInt(input.poke.includedIngredients, "pokeIncluded", "Escreve um número inteiro, por exemplo 5.", 0, 50),
        extraIngredientCents: readCents(input.poke.extraIngredientCents, "pokeExtra"),
      };
    }
    if (input?.whatsapp !== undefined) {
      const phone = normalizePhone(String(input.whatsapp));
      if (!phone) fields.whatsapp = "Escreve um telemóvel válido, por exemplo 911 832 176.";
      else changes.contacts = { ...current("contacts"), whatsapp: formatPhone(phone) };
    }
    if (input?.messages) {
      const messages: Record<string, string> = { ...current("messages") };
      for (const [key, value] of Object.entries(input.messages)) {
        if (!Object.hasOwn(messages, key)) throw new ActionError("Modelo inválido.");
        const text = String(value).trim();
        const error = text.length > 1000 ? "Máximo de 1000 caracteres." : templateError(key, text);
        if (error) fields[`messages.${key}`] = error;
        messages[key] = text;
      }
      changes.messages = messages;
    }
    if (input?.notices) {
      const notices = { confirmed: input.notices.confirmed === true, onTheWay: input.notices.onTheWay === true };
      // Com o número a mudar nesta gravação, o erro dele já aparece no campo.
      if ((notices.confirmed || notices.onTheWay) && input.whatsapp === undefined && !normalizePhone(current("contacts").whatsapp))
        fields.notices = "Para ligar um aviso, escreve primeiro um número de WhatsApp válido, em cima.";
      changes.notices = notices;
    }
    if (input?.login) {
      const countries = [...new Set(String(input.login.countries).slice(0, 500).split(/[\s,;]+/).map((c) => c.replace(/^(\+|00)/, "")).filter(Boolean))];
      if (!countries.length || countries.some((c) => !/^[1-9]\d{0,3}$/.test(c))) fields.loginCountries = "Escreve pelo menos um indicativo, de 1 a 4 algarismos. Por exemplo 351, 34.";
      const { mode, dailyCodes } = input.login;
      if (mode !== "livre" && mode !== "confirmar") throw new ActionError("Escolhe como se faz o pedido.");
      if (typeof dailyCodes !== "number" || !Number.isInteger(dailyCodes) || dailyCodes < 0 || dailyCodes > 5000) fields.loginDaily = "Escreve um número entre 0 e 5000.";
      changes.login = { ...current("login"), mode, dailyCodes, countries };
    }
    if (Object.keys(fields).length) throw new ActionError(Object.values(fields)[0], fields);

    await db.transaction(async (tx) => {
      for (const [key, value] of Object.entries(changes))
        if (!(await saveSettingsIfUnchanged(tx, key, value, versions?.[key]))) throw conflict();
      if (baseCents === null) return;
      const [poke] = await tx.select().from(t.categories).where(eq(t.categories.kind, "poke"));
      if (!poke) throw new ActionError("Falta a categoria dos pokes.");
      const rows = await tx.update(t.priceTiers).set({ priceCents: baseCents, active: true })
        .where(and(eq(t.priceTiers.categoryId, poke.id), eq(t.priceTiers.quantity, 1))).returning();
      if (!rows.length) await tx.insert(t.priceTiers).values({ categoryId: poke.id, quantity: 1, priceCents: baseCents });
    });
    publish("site", "catalogo");
    return undefined;
  });
}
