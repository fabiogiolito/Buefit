import "server-only";
import { db } from "@/db";
import { readSettings } from "@/db/catalog";
import type { OrderView } from "@/db/orders";
import { confirmationMessage } from "@/lib/messages";
import { siteUrl } from "@/lib/site-url";

export type OrderMessage = { phone: string; text: string };

/* A mensagem de confirmação, enquanto o pedido estiver confirmado ou em preparação. Um cliente apagado não tem a quem a enviar. */
export async function orderMessage(order: OrderView): Promise<OrderMessage | null> {
  if (order.erased || !order.phone || (order.status !== "confirmado" && order.status !== "em_preparacao")) return null;
  return { phone: order.phone, text: confirmationMessage(order, (await readSettings(db)).messages, siteUrl) };
}
