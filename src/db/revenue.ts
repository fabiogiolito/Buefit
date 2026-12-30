/* O que conta como receita. Esta regra só existe aqui: estatísticas, clientes e exportações usam revenueOrders().
   Contam os pedidos recebidos, aprovados, em preparação e entregues, pelo total gravado e no dia de entrega.
   Arquivados nunca contam. Os criados e nunca recebidos mostram-se à parte e nunca se somam. */
import { sql, type SQL } from "drizzle-orm";
import type { Period } from "../lib/period.ts";
import type { Db, Tx } from "./index.ts";
import { orderItems, orders } from "./schema.ts";

export const countsAsRevenue = sql`${orders.status} in ('recebido', 'aprovado', 'em_preparacao', 'entregue')`;
export const neverReceived = sql`${orders.status} = 'criado'`;

/* Uma linha por pedido, para usar como `with o as (…)`: as colunas de `orders`, as marmitas e o total separado em
   cobrado e a cobrar. As marmitas contam-se num select à parte, para juntar itens nunca multiplicar o total. */
export function revenueOrders(period?: Period, rule: SQL = countsAsRevenue): SQL {
  return sql`select ${orders}.*,
      case when ${orders.paymentStatus} = 'pago' then ${orders.totalCents} else 0 end as paid_cents,
      case when ${orders.paymentStatus} = 'pago' then 0 else ${orders.totalCents} end as due_cents,
      (select coalesce(sum(${orderItems.quantity}), 0) from ${orderItems}
        where ${orderItems.orderId} = ${orders.id} and ${orderItems.kind} in ('semanal', 'propria')) as meals
    from ${orders}
    where ${rule}${period ? sql` and ${orders.deliveryDate} between ${period.from}::date and ${period.to}::date` : sql``}`;
}

/* SUM e COUNT chegam do driver como texto. float8 chega como número e é exato até 2^53, muito acima de qualquer total em cêntimos. */
export const num = (value: SQL) => sql`coalesce(${value}, 0)::float8`;

export async function rows<T>(db: Db | Tx, query: SQL): Promise<T[]> {
  return (await db.execute(query)).rows as T[];
}

/* As somas de um conjunto de pedidos `o`, iguais em todas as vistas. */
export const measures = sql`
  ${num(sql`count(o.id)`)} as orders, ${num(sql`sum(o.meals)`)} as meals,
  ${num(sql`sum(o.subtotal_cents)`)} as "subtotalCents", ${num(sql`sum(o.discount_cents)`)} as "discountCents", ${num(sql`sum(o.delivery_fee_cents)`)} as "feeCents",
  ${num(sql`sum(o.paid_cents)`)} as "paidCents", ${num(sql`sum(o.due_cents)`)} as "dueCents", ${num(sql`sum(o.total_cents)`)} as "totalCents"`;
export type Measures = {
  orders: number; meals: number; subtotalCents: number; discountCents: number; feeCents: number; paidCents: number; dueCents: number; totalCents: number;
};
