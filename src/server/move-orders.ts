import "server-only";
import { asc, inArray } from "drizzle-orm";
import type { Db, Tx } from "@/db";
import { lockCustomers } from "@/db/customers";
import { countNotified } from "@/db/notices";
import { approvalDetails, changeStatus, getOrder } from "@/db/orders";
import { orders } from "@/db/schema";
import { isConfirmed } from "@/lib/credits";
import { menuDayWarning } from "@/lib/menu";
import { approvalWarning, missedDiscount, statusLabels, type OrderStatus } from "@/lib/orders";
import { getDeliveryDays } from "./delivery";
import { errorCode } from "./request";

export type Move = {
  moved: number[];
  left: { id: number; reference: string; name: string; reason: string }[];
  notices: number; // avisos postos na fila
  notified: number; // ao voltar a criado: os clientes que já tinham recebido o aviso de confirmação
  credits: { orders: number; cents: number }; // descontados, ou devolvidos ao voltar a criado
  due: { orders: number; cents: number };
};
type Input = { ids: number[]; from: OrderStatus; to: OrderStatus; userId: number; mode: "verificar" | "mover" | "anular" };

/* Fica de fora: desfaz só este pedido. */
class Left extends Error {}
class Preview extends Error {}

/* O que a janela de um só pedido assinalaria para alguém decidir. O saldo só se sabe depois de descontar. */
async function reasonsToStay(tx: Tx, id: number, to: OrderStatus, days: Awaited<ReturnType<typeof getDeliveryDays>>): Promise<string[]> {
  const order = await getOrder(tx, id);
  if (!order) return [];
  const date = order.deliveryDate;
  const missed = missedDiscount(order);
  return [
    to !== "entregue" && approvalWarning(date, days, date),
    to !== "entregue" && menuDayWarning(date, (await approvalDetails(tx, id)).menus),
    order.useCredits && order.dueCents > 0 && !order.phoneVerified && "Quer usar créditos e o cliente não está identificado.",
    missed > 0 && `Este número tem ${missed}% de desconto, que o pedido não aplicou.`,
  ].filter((reason) => typeof reason === "string");
}

/* Move vários pedidos do mesmo estado para outro: é o único sítio que o faz. Cada pedido passa ou fica por si, e um recusado nunca trava os outros.
   "verificar" faz tudo e desfaz a transação inteira no fim: assim a janela mostra o que vai mesmo acontecer, com o mesmo código, também quando
   vários pedidos partilham um saldo. "anular" chama-se com os estados trocados e só com os ids que passaram, e não aplica os motivos.
   Não é preciso lockDeliveryDate(): nenhum pedido muda de dia, e um criado já ocupa o seu lugar.
   ponytail: várias consultas por pedido, uma a seguir à outra. Chega para os pedidos de um dia; para milhares, ler tudo de uma vez. */
export async function moveOrders(db: Db, { ids, from, to, userId, mode }: Input): Promise<Move> {
  const move: Move = { moved: [], left: [], notices: 0, notified: 0, credits: { orders: 0, cents: 0 }, due: { orders: 0, cents: 0 } };
  const approving = mode !== "anular" && !isConfirmed(from) && isConfirmed(to);
  try {
    await db.transaction(async (tx) => {
      await lockCustomers(tx, "partilhado");
      const rows = await tx.select().from(orders).where(inArray(orders.id, ids)).orderBy(asc(orders.id)).for("update");
      const days = approving ? await getDeliveryDays(tx) : [];
      // Por ordem de id: se um saldo só chegar para um pedido, passa o mais antigo.
      for (const row of rows) {
        try {
          const result = await tx.transaction(async (step) => {
            const reasons = approving && row.status === from ? await reasonsToStay(step, row.id, to, days) : [];
            if (reasons.length) throw new Left(reasons.join(" "));
            const changed = await changeStatus(step, row.id, from, to, userId);
            if (!changed.ok) throw new Left(changed.current ? `Está agora como “${statusLabels[changed.current]}”.` : "O pedido não foi encontrado.");
            if (approving && row.useCredits && changed.credits.dueCents > 0) throw new Left("Quer usar créditos e o saldo não cobre o que falta pagar.");
            return changed;
          });
          const { beforeCents, afterCents, dueCents } = result.credits;
          move.moved.push(row.id);
          if (result.notice) move.notices++;
          if (beforeCents !== afterCents) move.credits = { orders: move.credits.orders + 1, cents: move.credits.cents + Math.abs(afterCents - beforeCents) };
          if (dueCents > 0) move.due = { orders: move.due.orders + 1, cents: move.due.cents + dueCents };
        } catch (error) {
          if (!(error instanceof Left)) console.error("Falha a mover o pedido", row.id, errorCode(error));
          move.left.push({
            id: row.id, reference: row.reference, name: row.customerId === null ? "Cliente apagado" : row.customerName || "Sem nome",
            reason: error instanceof Left ? error.message : "Não foi possível mover.",
          });
        }
      }
      if (to === "criado") move.notified = await countNotified(tx, rows.filter((row) => move.moved.includes(row.id)), new Date(), "confirmado");
      if (mode === "verificar") throw new Preview();
    });
  } catch (error) {
    if (!(error instanceof Preview)) throw error;
  }
  return move;
}
