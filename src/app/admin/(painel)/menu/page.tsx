import type { Metadata } from "next";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { weeklyMenuItems, weeklyMenus, categories } from "@/db/schema";
import { lisbonNow } from "@/lib/dates";
import { gapText, menuLabel, menuState, orderGaps, orderWindow, proposedOrdersFrom, proposeWeek, weekChoices, weekKey, weekLabel, weekPeriod } from "@/lib/menu";
import { requireUser } from "@/server/auth";
import { MenuList } from "./menu-list";
import { menuPlan } from "./plan";

export const metadata: Metadata = { title: "Menu da semana" };

export default async function Page() {
  await requireUser();
  const [menus, items, plan] = await Promise.all([
    db.select().from(weeklyMenus).orderBy(desc(weeklyMenus.year), desc(weeklyMenus.week)),
    db.select({ menuId: weeklyMenuItems.menuId, name: weeklyMenuItems.name, kind: categories.kind }).from(weeklyMenuItems)
      .innerJoin(categories, eq(categories.id, weeklyMenuItems.categoryId)).where(eq(weeklyMenuItems.active, true)).orderBy(asc(weeklyMenuItems.position)),
    menuPlan(),
  ]);
  const now = new Date();
  const today = lisbonNow(now).date;
  const taken = menus.map(weekKey);
  const proposed = proposeWeek(today, taken);
  // A proposta pode ficar depois das 8 semanas, se estiverem todas feitas.
  const choices = [...weekChoices(today), proposed].filter((w, i, all) => all.findIndex((x) => weekKey(x) === weekKey(w)) === i);
  return (
    <MenuList
      today={today}
      plan={plan}
      gaps={orderGaps(menus, plan, now).map((gap) => ({ text: gapText(gap, now), started: gap.from <= now }))}
      proposed={weekKey(proposed)}
      choices={choices.map((w) => ({ key: weekKey(w), label: weekLabel(w), dates: { ...weekPeriod(w), ordersFrom: proposedOrdersFrom(plan, weekPeriod(w).startsOn), ordersFromEdited: false }, taken: taken.includes(weekKey(w)) }))}
      menus={menus.map((m) => {
        const own = items.filter((i) => i.menuId === m.id);
        return {
          id: m.id, key: weekKey(m), label: menuLabel(m), ...menuState(m, menus, plan, now), startsOn: m.startsOn, ordersFrom: m.ordersFrom, ordersUntil: orderWindow(m, menus, plan)?.to ?? null,
          dishes: own.filter((i) => i.kind === "semanal").length, names: own.map((i) => i.name),
        };
      })}
    />
  );
}
