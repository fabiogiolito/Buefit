import type { Metadata } from "next";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { weeklyMenuItems, weeklyMenus, categories } from "@/db/schema";
import { lisbonNow } from "@/lib/dates";
import { proposeWeek, weekChoices, weekKey, weekLabel } from "@/lib/menu";
import { requireUser } from "@/server/auth";
import { MenuList } from "./menu-list";

export const metadata: Metadata = { title: "Menu da semana" };

export default async function Page() {
  await requireUser();
  const [menus, items] = await Promise.all([
    db.select().from(weeklyMenus).orderBy(desc(weeklyMenus.year), desc(weeklyMenus.week)),
    db.select({ menuId: weeklyMenuItems.menuId, name: weeklyMenuItems.name, kind: categories.kind }).from(weeklyMenuItems)
      .innerJoin(categories, eq(categories.id, weeklyMenuItems.categoryId)).where(eq(weeklyMenuItems.active, true)).orderBy(asc(weeklyMenuItems.position)),
  ]);
  const today = lisbonNow().date;
  const taken = menus.map(weekKey);
  const proposed = proposeWeek(today, taken);
  // A proposta pode ficar depois das 8 semanas, se estiverem todas feitas.
  const choices = [...weekChoices(today), proposed].filter((w, i, all) => all.findIndex((x) => weekKey(x) === weekKey(w)) === i);
  const current = menus.find((m) => m.status === "publicado");
  return (
    <MenuList
      proposed={weekKey(proposed)}
      choices={choices.map((w) => ({ key: weekKey(w), label: weekLabel(w), taken: taken.includes(weekKey(w)) }))}
      menus={menus.map((m) => {
        const own = items.filter((i) => i.menuId === m.id);
        return {
          id: m.id, key: weekKey(m), label: weekLabel(m), live: m.id === current?.id, status: m.status,
          dishes: own.filter((i) => i.kind === "semanal").length, names: own.map((i) => i.name),
        };
      })}
    />
  );
}
