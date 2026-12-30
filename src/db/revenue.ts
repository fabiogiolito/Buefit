/* O que conta como receita. Esta regra só existe aqui: estatísticas, clientes e exportações usam revenueOrders().
   Contam os pedidos recebidos, aprovados, em preparação e entregues, no dia de entrega e pelo total gravado menos os
   créditos de troca, que são um desconto. Receita = cobrado + créditos pagos antes + a cobrar, em todas as vistas.
   O dinheiro dos carregamentos entrou noutro dia: vê-se à parte (creditLoads(), em stats.ts) e nunca se soma à receita.
   Arquivados nunca contam. Os criados e nunca recebidos mostram-se à parte e nunca se somam. */
import { sql, type SQL } from "drizzle-orm";
import type { Period } from "../lib/period.ts";
import type { Db, Tx } from "./index.ts";
import { orderItems, orders } from "./schema.ts";

export const countsAsRevenue = sql`${orders.status} in ('recebido', 'aprovado', 'em_preparacao', 'entregue')`;
export const neverReceived = sql`${orders.status} = 'criado'`;

const due = sql`greatest(${orders.totalCents} - ${orders.creditCents} - ${orders.receivedCents}, 0)`;
export const ONLY_CREDITS = -1;

/* Uma linha por pedido, para usar como `with o as (…)`: as colunas de `orders`, as marmitas e a receita separada em
   cobrado, créditos pagos antes e a cobrar. `method_id` é o método, ou -1 quando os créditos cobrem tudo. As marmitas contam-se num select à parte, para juntar itens nunca multiplicar o total. */
export function revenueOrders(period?: Period, rule: SQL = countsAsRevenue): SQL {
  return sql`select ${orders}.*,
      ${orders.totalCents} - ${orders.tradeCreditCents} as revenue_cents,
      ${orders.creditCents} - ${orders.tradeCreditCents} as prepaid_cents,
      ${due} as due_cents,
      ${orders.totalCents} - ${orders.creditCents} - ${due} as paid_cents,
      case when ${orders.creditCents} > 0 and ${orders.creditCents} >= ${orders.totalCents} then ${ONLY_CREDITS}::int else ${orders.paymentMethodId} end as method_id,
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
  ${num(sql`sum(o.subtotal_cents)`)} as "subtotalCents", ${num(sql`sum(o.discount_cents)`)} as "discountCents", ${num(sql`sum(o.customer_discount_cents)`)} as "customerDiscountCents", ${num(sql`sum(o.delivery_fee_cents)`)} as "feeCents",
  ${num(sql`sum(o.paid_cents)`)} as "paidCents", ${num(sql`sum(o.prepaid_cents)`)} as "prepaidCents", ${num(sql`sum(o.due_cents)`)} as "dueCents",
  ${num(sql`sum(o.trade_credit_cents)`)} as "tradeCents", ${num(sql`sum(o.revenue_cents)`)} as "totalCents"`;
/* totalCents é a receita: subtotal − descontos − créditos de troca + taxas, ou cobrado + pagos antes + a cobrar. */
export type Measures = {
  orders: number; meals: number; subtotalCents: number; discountCents: number; feeCents: number;
  customerDiscountCents: number; // já incluído em discountCents
  paidCents: number; prepaidCents: number; dueCents: number; tradeCents: number; totalCents: number;
};
