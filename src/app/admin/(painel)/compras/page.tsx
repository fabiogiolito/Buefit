import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { readDeliveries } from "@/db/agenda";
import { kitchenOrders } from "@/db/orders";
import { mealSizes } from "@/db/schema";
import { readShopping } from "@/db/shopping";
import { isDay, lisbonNow } from "@/lib/dates";
import { nextDelivery } from "@/lib/delivery";
import { productionLines } from "@/lib/kitchen";
import { requireUser } from "@/server/auth";
import { ShoppingList } from "./shopping-list";

export const metadata: Metadata = { title: "Compras" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const { dia } = await searchParams;
  const today = lisbonNow().date;
  const chosen = isDay(dia) ? dia : null;
  const [deliveries, shopping] = await Promise.all([readDeliveries(db, today, chosen), readShopping(db)]);
  const date = dia === "tudo" ? null : chosen ?? nextDelivery(deliveries, today);
  const [orders, sizes] = await Promise.all([date ? kitchenOrders(db, date) : [], db.select({ code: mealSizes.code }).from(mealSizes).orderBy(asc(mealSizes.position), asc(mealSizes.id))]);
  return <ShoppingList {...shopping} deliveries={deliveries} date={date} today={today} production={orders.length ? productionLines(orders) : null} sizes={sizes.map((s) => s.code)} />;
}
