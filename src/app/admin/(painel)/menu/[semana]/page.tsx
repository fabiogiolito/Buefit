import type { Metadata } from "next";
import { and, asc, desc, eq, or } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import * as t from "@/db/schema";
import { isoWeek, lisbonNow } from "@/lib/dates";
import { dishKey, parseWeekKey, weekKey, weekLabel } from "@/lib/menu";
import { readDiets } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { MenuEditor, type Suggestion } from "./menu-editor";

export const metadata: Metadata = { title: "Menu da semana" };

export default async function Page({ params }: { params: Promise<{ semana: string }> }) {
  await requireUser();
  const week = parseWeekKey((await params).semana);
  if (!week) notFound();
  const [menus, history, categories, diets, sizes, tiers] = await Promise.all([
    db.select().from(t.weeklyMenus).orderBy(desc(t.weeklyMenus.year), desc(t.weeklyMenus.week)),
    db.select({ item: t.weeklyMenuItems, year: t.weeklyMenus.year, week: t.weeklyMenus.week }).from(t.weeklyMenuItems)
      .innerJoin(t.weeklyMenus, eq(t.weeklyMenus.id, t.weeklyMenuItems.menuId)).where(eq(t.weeklyMenuItems.active, true))
      .orderBy(desc(t.weeklyMenus.year), desc(t.weeklyMenus.week), asc(t.weeklyMenuItems.position), asc(t.weeklyMenuItems.id)),
    db.select().from(t.categories).where(or(eq(t.categories.kind, "semanal"), eq(t.categories.weekly, true))).orderBy(asc(t.categories.position)),
    readDiets(),
    db.select().from(t.mealSizes).where(eq(t.mealSizes.active, true)).orderBy(asc(t.mealSizes.position), asc(t.mealSizes.id)),
    db.select().from(t.priceTiers).where(and(eq(t.priceTiers.quantity, 1), eq(t.priceTiers.active, true))),
  ]);
  const menu = menus.find((m) => weekKey(m) === weekKey(week));
  if (!menu) notFound();

  /* Um prato por nome: a escrita e a semana mais recentes, com as dietas da última vez que foi classificado. */
  const suggestions = new Map<string, Suggestion>();
  for (const { item, ...from } of history) {
    if (item.menuId === menu.id) continue;
    const key = `${item.categoryId}:${dishKey(item.name)}`;
    const diet = { violates: item.violates, unreviewed: item.unreviewed };
    const seen = suggestions.get(key);
    if (!seen) suggestions.set(key, { categoryId: item.categoryId, name: item.name, week: `semana ${from.week} de ${from.year}`, diets: diet });
    else if (seen.diets.violates === null && diet.violates) seen.diets = diet;
  }

  const published = menus.filter((m) => m.status === "publicado");
  const thisWeek = weekKey(isoWeek(lisbonNow().date));
  const price = (categoryId: number, sizeId: number | null) => tiers.find((x) => x.categoryId === categoryId && x.sizeId === sizeId)?.priceCents ?? null;
  const next = published.find((m) => m.id !== menu.id);
  return (
    <MenuEditor
      key={menu.id}
      menu={{
        id: menu.id, label: weekLabel(menu), status: menu.status, version: menu.updatedAt.toISOString(),
        live: published[0]?.id === menu.id, past: weekKey(menu) < thisWeek, future: weekKey(menu) > thisWeek,
        // O que o site passa a mostrar: ao publicar este menu, e ao retirá-lo.
        becomesLive: !published[0] || weekKey(menu) >= weekKey(published[0]),
        fallback: next ? weekLabel(next) : null,
      }}
      items={history.filter(({ item }) => item.menuId === menu.id).map(({ item }) => ({
        id: item.id, categoryId: item.categoryId, name: item.name, extraCents: item.extraCents, diets: { violates: item.violates, unreviewed: item.unreviewed },
      }))}
      sections={categories.map((c) => ({
        id: c.id, name: c.kind === "semanal" ? "Marmitas" : c.name, meals: c.kind === "semanal",
        prices: c.kind === "semanal" ? sizes.map((s) => ({ label: s.code, cents: price(c.id, s.id) })) : [{ label: "", cents: price(c.id, null) }],
      }))}
      diets={diets}
      suggestions={[...suggestions.values()]}
    />
  );
}
