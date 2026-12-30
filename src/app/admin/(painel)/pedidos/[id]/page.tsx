import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { getOrder, toId } from "@/db/orders";
import { paymentMethods } from "@/db/schema";
import { siteUrl } from "@/lib/site-url";
import { requireUser } from "@/server/auth";
import { formOptions } from "../options";
import { OrderDetail } from "./order-detail";

export const metadata: Metadata = { title: "Pedido" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const id = toId(Number((await params).id));
  const order = id && await getOrder(db, id);
  if (!order) notFound();
  const [options, methods] = await Promise.all([
    formOptions(order.zoneId),
    db.select({ id: paymentMethods.id, name: paymentMethods.name, active: paymentMethods.active }).from(paymentMethods).orderBy(asc(paymentMethods.position), asc(paymentMethods.id)),
  ]);
  return <OrderDetail key={order.id} order={order} options={options} methods={methods} publicUrl={`${siteUrl}/pedido/${order.token}`} />;
}
