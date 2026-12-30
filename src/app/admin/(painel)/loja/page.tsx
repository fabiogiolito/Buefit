import type { Metadata } from "next";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { readPlan } from "@/db/agenda";
import { codeSummary } from "@/db/customer-login";
import * as t from "@/db/schema";
import { defaultSettings, type Settings } from "@/db/settings";
import { addDays, lisbonNow, shortDay, weekdaysText } from "@/lib/dates";
import { cutoffSentence, deliveryDates } from "@/lib/delivery";
import { requireUser } from "@/server/auth";
import { readSettingsForEdit } from "@/server/settings";
import { whatsappMode } from "@/server/whatsapp";
import { itemState } from "../components/state";
import { ShopEditor, type Classifiable } from "./shop-editor";

export const metadata: Metadata = { title: "Loja" };

export default async function Page() {
  await requireUser();
  const now = new Date();
  const today = lisbonNow(now).date;
  const [zones, payments, diets, { saved, versions }, base, ingredients, pokes, products, dishes, codes, plan] = await Promise.all([
    db.select().from(t.zones).orderBy(asc(t.zones.position), asc(t.zones.id)),
    db.select().from(t.paymentMethods).orderBy(asc(t.paymentMethods.position), asc(t.paymentMethods.id)),
    db.select().from(t.diets).orderBy(asc(t.diets.position), asc(t.diets.key)),
    readSettingsForEdit(),
    db.select({ priceCents: t.priceTiers.priceCents }).from(t.priceTiers).innerJoin(t.categories, eq(t.categories.id, t.priceTiers.categoryId))
      .where(and(eq(t.categories.kind, "poke"), eq(t.priceTiers.quantity, 1), eq(t.priceTiers.active, true))),
    db.select().from(t.ingredients).where(isNull(t.ingredients.archivedAt)).orderBy(asc(t.ingredients.categoryId), asc(t.ingredients.position)),
    db.select().from(t.pokeOptions).where(isNull(t.pokeOptions.archivedAt)).orderBy(asc(t.pokeOptions.kind), asc(t.pokeOptions.position)),
    db.select().from(t.products).where(isNull(t.products.archivedAt)).orderBy(asc(t.products.position)),
    db.select({ item: t.weeklyMenuItems, menu: t.weeklyMenus }).from(t.weeklyMenuItems).innerJoin(t.weeklyMenus, eq(t.weeklyMenus.id, t.weeklyMenuItems.menuId))
      .where(eq(t.weeklyMenuItems.active, true)).orderBy(asc(t.weeklyMenus.year), asc(t.weeklyMenus.week), asc(t.weeklyMenuItems.position)),
    codeSummary(db),
    readPlan(db, today),
  ]);
  const setting = <K extends keyof Settings>(key: K) => ({ ...defaultSettings[key], ...saved[key] }) as Settings[K];

  const pick = (list: Classifiable["list"], where: string, row: { id: number; name: string; violates: string[] | null; unreviewed: string[] }): Classifiable =>
    ({ list, where, id: row.id, name: row.name, diets: { violates: row.violates, unreviewed: row.unreviewed } });
  const items = [
    // Só os menus que ainda não terminaram.
    ...dishes.filter((d) => d.menu.endsOn >= today).map((d) => pick("weeklyMenuItems", `Menu da semana ${d.menu.week}`, d.item)),
    ...ingredients.map((r) => pick("ingredients", "Marmitas", r)), ...pokes.map((r) => pick("pokeOptions", "Pokes", r)), ...products.map((r) => pick("products", "Produtos", r)),
  ];
  const { includedIngredients, extraIngredientCents } = setting("poke");
  const next = plan ? deliveryDates(today, addDays(today, 60), plan).slice(0, 3) : [];
  // Sem dias da semana ainda pode haver dias extra.
  const delivery = plan && (plan.rules.weekdays.length || next.length)
    ? { weekdays: weekdaysText(plan.rules.weekdays) || "Só em dias extra", capacity: plan.rules.dailyCapacity, cutoff: cutoffSentence(plan, now), next: next.map((date) => shortDay(date, today)) } : null;
  return (
    <ShopEditor
      delivery={delivery}
      zones={zones.map((z) => ({ id: z.id, name: z.name, feeCents: z.feeCents, state: itemState(z) }))}
      payments={payments.map((p) => ({ id: p.id, name: p.name, state: itemState(p) }))}
      diets={diets.map((d) => ({ key: d.key, name: d.name, type: d.type, state: itemState(d) }))}
      items={items}
      settings={{ poke: { baseCents: base[0]?.priceCents ?? null, includedIngredients, extraIngredientCents }, whatsapp: setting("contacts").whatsapp, messages: setting("messages"), notices: setting("notices"),
        login: { mode: setting("login").mode, dailyCodes: setting("login").dailyCodes, countries: setting("login").countries.join(", ") } }}
      codes={whatsappMode() === "desligado" ? null : codes}
      versions={{ poke: versions.poke ?? "", contacts: versions.contacts ?? "", messages: versions.messages ?? "", login: versions.login ?? "", notices: versions.notices ?? "" }}
      live={whatsappMode() === "meta"}
    />
  );
}
