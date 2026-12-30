/* Os três ficheiros CSV das estatísticas. Têm dados de clientes: geram-se a pedido e nunca se guardam no servidor.
   As notas internas nunca saem. ponytail: o ficheiro monta-se em memória; passar a stream se chegar perto dos 4,5 MB que a Vercel aceita numa resposta. */
import { sql } from "drizzle-orm";
import { csvDate, csvMoney, csvNumber, csvPhone, csvText, toCsv } from "../lib/csv.ts";
import { lisbonNow } from "../lib/dates.ts";
import { orderNumber } from "../lib/format.ts";
import { paymentLabels, statusLabels, type OrderStatus, type PaymentStatus } from "../lib/orders.ts";
import { periodLabel, unitLabel, type Period } from "../lib/period.ts";
import type { Db, Tx } from "./index.ts";
import { num, revenueOrders, rows, type Measures } from "./revenue.ts";
import { neverReceivedTotals, periodTotals, totalsByMethod, totalsByTime, totalsByZone } from "./stats.ts";

type Source = Db | Tx;

/* Descontos com sinal, para subtotal + descontos + taxa dar o total. */
async function ordersCsv(db: Source, period: Period) {
  const found = await rows<{
    id: number; deliveryDate: string; createdAt: string; status: OrderStatus; erased: boolean; name: string | null; phone: string | null; address: string; zone: string; notes: string | null;
    subtotalCents: number; discountCents: number; feeCents: number; totalCents: number; method: string | null; payment: PaymentStatus;
  }>(db, sql`
    with o as (${revenueOrders(period)})
    select o.id, o.delivery_date as "deliveryDate", o.created_at as "createdAt", o.status, o.customer_id is null as erased, coalesce(o.customer_name, c.name) as name,
      o.customer_phone as phone, o.address, o.zone_name as zone, o.notes, o.subtotal_cents as "subtotalCents", o.discount_cents as "discountCents",
      o.delivery_fee_cents as "feeCents", o.total_cents as "totalCents", m.name as method, o.payment_status as payment
    from o left join customers c on c.id = o.customer_id left join payment_methods m on m.id = o.payment_method_id order by o.delivery_date, o.id`);
  return toCsv(
    ["Número", "Dia de entrega", "Criado em", "Estado", "Cliente", "Telemóvel", "Morada", "Zona", "Notas do cliente", "Subtotal", "Descontos", "Taxa de entrega", "Total", "Método de pagamento", "Situação do pagamento"],
    found.map((o) => [
      csvText(orderNumber(o.id)), csvDate(o.deliveryDate), csvDate(lisbonNow(new Date(o.createdAt)).date), csvText(statusLabels[o.status]),
      csvText(o.erased ? "Cliente apagado" : o.name), csvPhone(o.phone), csvText(o.address), csvText(o.zone), csvText(o.notes),
      csvMoney(o.subtotalCents), csvMoney(-o.discountCents), csvMoney(o.feeCents), csvMoney(o.totalCents), csvText(o.method ?? "Por combinar"), csvText(paymentLabels[o.payment]),
    ]),
  );
}

async function itemsCsv(db: Source, period: Period) {
  const found = await rows<{ orderId: number; deliveryDate: string; category: string; name: string; size: string | null; components: string | null; quantity: number; unitCents: number; totalCents: number }>(db, sql`
    with o as (${revenueOrders(period)})
    select o.id as "orderId", o.delivery_date as "deliveryDate", i.category_name as category, i.name, i.size_name as size, i.quantity, i.unit_price_cents as "unitCents",
      ${num(sql`i.unit_price_cents::bigint * i.quantity`)} as "totalCents",
      (select string_agg(c.name, ', ' order by c.position) from order_item_components c where c.order_item_id = i.id) as components
    from o join order_items i on i.order_id = o.id order by o.delivery_date, o.id, i.position, i.id`);
  return toCsv(
    ["Número do pedido", "Dia de entrega", "Tipo", "Nome", "Tamanho", "Componentes", "Quantidade", "Preço unitário", "Total antes de descontos de pacote"],
    found.map((i) => [
      csvText(orderNumber(i.orderId)), csvDate(i.deliveryDate), csvText(i.category), csvText(i.name), csvText(i.size), csvText(i.components),
      csvNumber(i.quantity), csvMoney(i.unitCents), csvMoney(i.totalCents),
    ]),
  );
}

async function totalsCsv(db: Source, period: Period) {
  const line = (view: string, label: string, m: Measures, revenue = true) => [
    csvText(view), label, csvNumber(m.orders), csvNumber(m.meals), csvMoney(m.subtotalCents), csvMoney(-m.discountCents), csvMoney(m.feeCents),
    ...(revenue ? [m.paidCents, m.dueCents, m.totalCents].map(csvMoney) : ["", "", ""]),
  ];
  const totals = await periodTotals(db, period);
  const days = await totalsByTime(db, period, "dia");
  const months = await totalsByTime(db, period, "mes");
  const methods = await totalsByMethod(db, period);
  const zones = await totalsByZone(db, period, period);
  const waiting = await neverReceivedTotals(db, period);
  return toCsv(
    ["Vista", "Linha", "Encomendas", "Marmitas", "Subtotal", "Descontos", "Taxas de entrega", "Cobrado", "A cobrar", "Receita"],
    [
      line("Período", csvText(periodLabel(period)), totals),
      ...days.map((d) => line("Dia", csvDate(d.start), d)),
      ...months.map((m) => line("Mês", csvText(unitLabel("mes", m.start)), m)),
      ...methods.map((m) => line("Método", csvText(m.name), m)),
      ...zones.map((z) => line("Zona", csvText(z.name), z)),
      line("Nunca recebidos", csvText("Criados e nunca recebidos"), waiting, false),
    ],
  );
}

export const exportKinds = { pedidos: ordersCsv, itens: itemsCsv, totais: totalsCsv };
export type ExportKind = keyof typeof exportKinds;
export const exportName = (kind: ExportKind, { from, to }: Period) => `buefit-${kind}-${from}-a-${to}.csv`;
