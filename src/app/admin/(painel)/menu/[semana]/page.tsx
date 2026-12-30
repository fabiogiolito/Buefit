import type { Metadata } from "next";
import { and, asc, desc, eq, ne, or } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import * as t from "@/db/schema";
import { toLisbonInput } from "@/lib/dates";
import { dishKey, menuLabel, menuState, parseWeekKey, weekKey } from "@/lib/menu";
import { readDiets } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { menuPlan } from "../plan";
import { MenuEditor, type Suggestion } from "./menu-editor";

export const metadata: Metadata = { title: "Menu da semana" };

export default async function Page({ params }: { params: Promise<{ semana: string }> }) {
  await requireUser();
  const week = parseWeekKey((await params).semana);
  if (!week) notFound();
  const [menus, history, categories, diets, sizes, tiers, plan] = await Promise.all([
    db.select().from(t.weeklyMenus).orderBy(desc(t.weeklyMenus.year), desc(t.weeklyMenus.week)),
    db.select({ item: t.weeklyMenuItems, year: t.weeklyMenus.year, week: t.weeklyMenus.week }).from(t.weeklyMenuItems)
      .innerJoin(t.weeklyMenus, eq(t.weeklyMenus.id, t.weeklyMenuItems.menuId)).where(eq(t.weeklyMenuItems.active, true))
      .orderBy(desc(t.weeklyMenus.year), desc(t.weeklyMenus.week), asc(t.weeklyMenuItems.position), asc(t.weeklyMenuItems.id)),
    db.select().from(t.categories).where(or(eq(t.categories.kind, "semanal"), eq(t.categories.weekly, true))).orderBy(asc(t.categories.position)),
    readDiets(),
    db.select().from(t.mealSizes).where(eq(t.mealSizes.active, true)).orderBy(asc(t.mealSizes.position), asc(t.mealSizes.id)),
    db.select().from(t.priceTiers).where(and(eq(t.priceTiers.quantity, 1), eq(t.priceTiers.active, true))),
    menuPlan(),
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

  /* Os dias dos pedidos que já têm itens deste menu, para avisar ao mudar as datas. */
  const ordered = await db.selectDistinct({ id: t.orders.id, date: t.orders.deliveryDate }).from(t.orders)
    .innerJoin(t.orderItems, eq(t.orderItems.orderId, t.orders.id)).innerJoin(t.weeklyMenuItems, eq(t.weeklyMenuItems.id, t.orderItems.menuItemId))
    .where(and(eq(t.weeklyMenuItems.menuId, menu.id), ne(t.orders.status, "arquivado")));
  const price = (categoryId: number, sizeId: number | null) => tiers.find((x) => x.categoryId === categoryId && x.sizeId === sizeId)?.priceCents ?? null;
  const now = new Date();
  return (
    <MenuEditor
      key={menu.id}
      menu={{
        id: menu.id, label: menuLabel(menu), status: menu.status, version: menu.updatedAt.toISOString(),
        ...menuState(menu, menus, plan, now), orderDates: ordered.map((o) => o.date),
        dates: { startsOn: menu.startsOn, endsOn: menu.endsOn, ordersFrom: toLisbonInput(menu.ordersFrom), ordersFromEdited: menu.ordersFromEdited },
      }}
      others={menus.filter((m) => m.id !== menu.id && m.status === "publicado").map((m) => ({ id: m.id, status: m.status, startsOn: m.startsOn, endsOn: m.endsOn, ordersFrom: m.ordersFrom, label: menuLabel(m) }))}
      plan={plan}
      now={now}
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
