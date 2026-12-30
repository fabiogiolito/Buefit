import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { readSettings } from "@/db/catalog";
import { getOrder, toId } from "@/db/orders";
import { paymentMethods } from "@/db/schema";
import { siteUrl } from "@/lib/site-url";
import { requireUser } from "@/server/auth";
import { noticesLive, sendOverdueNotices } from "@/server/notices";
import { asksCode } from "@/server/whatsapp";
import { orderMessage } from "../message";
import { formOptions } from "../options";
import { OrderDetail } from "./order-detail";

export const metadata: Metadata = { title: "Pedido" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  await sendOverdueNotices();
  const id = toId(Number((await params).id));
  const order = id && await getOrder(db, id);
  if (!order) notFound();
  const [options, methods, { login }, message] = await Promise.all([
    formOptions(order.zoneId),
    db.select({ id: paymentMethods.id, name: paymentMethods.name, active: paymentMethods.active }).from(paymentMethods).orderBy(asc(paymentMethods.position), asc(paymentMethods.id)),
    readSettings(db),
    orderMessage(order),
  ]);
  return <OrderDetail key={order.id} order={order} options={options} methods={methods} asked={asksCode(login)} message={message} live={noticesLive()} publicUrl={`${siteUrl}/pedido/${order.token}`} />;
}
