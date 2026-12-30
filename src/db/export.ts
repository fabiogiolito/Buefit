/* Os quatro ficheiros CSV das estatísticas. Têm dados de clientes: geram-se a pedido e nunca se guardam no servidor.
   As notas internas nunca saem, nem o motivo dos créditos. ponytail: o ficheiro monta-se em memória; passar a stream se chegar perto dos 4,5 MB que a Vercel aceita numa resposta. */
import { sql } from "drizzle-orm";
import { csvDate, csvMoney, csvNumber, csvPhone, csvText, toCsv } from "../lib/csv.ts";
import { sourceLabels, type CreditSource } from "../lib/credits.ts";
import { lisbonNow, TIME_ZONE } from "../lib/dates.ts";
import { orderNumber } from "../lib/format.ts";
import { paymentLabels, statusLabels, type OrderStatus, type PaymentStatus } from "../lib/orders.ts";
import { periodLabel, unitLabel, type Period } from "../lib/period.ts";
import type { Db, Tx } from "./index.ts";
import { num, ONLY_CREDITS, revenueOrders, rows, type Measures } from "./revenue.ts";
import { neverReceivedTotals, periodTotals, totalsByMethod, totalsByTime, totalsByZone } from "./stats.ts";

type Source = Db | Tx;

/* Descontos com sinal, para subtotal + descontos + taxa dar o total. Os créditos de troca também: total + troca dá a receita.
   As colunas dos créditos e a do desconto do cliente, que já está incluído em "Descontos", ficam no fim, para não deslocar as que a equipa já usa. */
async function ordersCsv(db: Source, period: Period) {
  const found = await rows<{
    reference: string; deliveryDate: string; createdAt: string; status: OrderStatus; erased: boolean; name: string | null; phone: string | null; address: string; zone: string; notes: string | null;
    subtotalCents: number; discountCents: number; feeCents: number; totalCents: number; tradeCents: number; prepaidCents: number; customerDiscountCents: number; method: string | null; payment: PaymentStatus;
  }>(db, sql`
    with o as (${revenueOrders(period)})
    select o.reference, o.delivery_date as "deliveryDate", o.created_at as "createdAt", o.status, o.customer_id is null as erased, coalesce(o.customer_name, c.name) as name,
      o.customer_phone as phone, o.address, o.zone_name as zone, o.notes, o.subtotal_cents as "subtotalCents", o.discount_cents as "discountCents",
      o.delivery_fee_cents as "feeCents", o.total_cents as "totalCents", o.trade_credit_cents as "tradeCents", o.prepaid_cents as "prepaidCents", o.customer_discount_cents as "customerDiscountCents",
      case when o.method_id = ${ONLY_CREDITS}::int then 'Só créditos' else m.name end as method, o.payment_status as payment
    from o left join customers c on c.id = o.customer_id left join payment_methods m on m.id = o.method_id order by o.delivery_date, o.id`);
  return toCsv(
    ["Número", "Dia de entrega", "Criado em", "Estado", "Cliente", "Telemóvel", "Morada", "Zona", "Notas do cliente", "Subtotal", "Descontos", "Taxa de entrega", "Total", "Método de pagamento", "Situação do pagamento", "Créditos de troca", "Créditos pagos antes", "Desconto do cliente"],
    found.map((o) => [
      csvText(orderNumber(o.reference)), csvDate(o.deliveryDate), csvDate(lisbonNow(new Date(o.createdAt)).date), csvText(statusLabels[o.status]),
      csvText(o.erased ? "Cliente apagado" : o.name), csvPhone(o.phone), csvText(o.address), csvText(o.zone), csvText(o.notes),
      csvMoney(o.subtotalCents), csvMoney(-o.discountCents), csvMoney(o.feeCents), csvMoney(o.totalCents), csvText(o.method ?? "Por combinar"), csvText(paymentLabels[o.payment]),
      csvMoney(-o.tradeCents), csvMoney(o.prepaidCents), csvMoney(-o.customerDiscountCents),
    ]),
  );
}

async function itemsCsv(db: Source, period: Period) {
  const found = await rows<{ reference: string; deliveryDate: string; category: string; name: string; size: string | null; components: string | null; quantity: number; unitCents: number; totalCents: number; customerDiscountCents: number }>(db, sql`
    with o as (${revenueOrders(period)})
    select o.reference, o.delivery_date as "deliveryDate", i.category_name as category, i.name, i.size_name as size, i.quantity, i.unit_price_cents as "unitCents",
      ${num(sql`i.unit_price_cents::bigint * i.quantity`)} as "totalCents", ${num(sql`i.customer_discount_cents::bigint * i.quantity`)} as "customerDiscountCents",
      (select string_agg(c.name, ', ' order by c.position) from order_item_components c where c.order_item_id = i.id) as components
    from o join order_items i on i.order_id = o.id order by o.delivery_date, o.id, i.position, i.id`);
  return toCsv(
    ["Número do pedido", "Dia de entrega", "Tipo", "Nome", "Tamanho", "Componentes", "Quantidade", "Preço unitário", "Total antes de descontos de pacote", "Desconto do cliente"],
    found.map((i) => [
      csvText(orderNumber(i.reference)), csvDate(i.deliveryDate), csvText(i.category), csvText(i.name), csvText(i.size), csvText(i.components),
      csvNumber(i.quantity), csvMoney(i.unitCents), csvMoney(i.totalCents), csvMoney(-i.customerDiscountCents),
    ]),
  );
}

async function totalsCsv(db: Source, period: Period) {
  const line = (view: string, label: string, m: Measures, revenue = true) => [
    csvText(view), label, csvNumber(m.orders), csvNumber(m.meals), csvMoney(m.subtotalCents), csvMoney(-m.discountCents), csvMoney(m.feeCents),
    ...(revenue ? [m.paidCents, m.dueCents, m.totalCents, -m.tradeCents, m.prepaidCents].map(csvMoney) : ["", "", "", "", ""]),
    csvMoney(-m.customerDiscountCents),
  ];
  const totals = await periodTotals(db, period);
  const days = await totalsByTime(db, period, "dia");
  const months = await totalsByTime(db, period, "mes");
  const methods = await totalsByMethod(db, period);
  const zones = await totalsByZone(db, period, period);
  const waiting = await neverReceivedTotals(db, period);
  return toCsv(
    ["Vista", "Linha", "Encomendas", "Marmitas", "Subtotal", "Descontos", "Taxas de entrega", "Cobrado", "A cobrar", "Receita", "Créditos de troca", "Créditos pagos antes", "Desconto do cliente"],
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

const kindLabels = { atribuicao: "Atribuídos", retirada: "Retirados", desconto: "Usados em pedido", devolucao: "Devolvidos de pedido" };

/* Todos os movimentos do período. O dia de um carregamento é aquele em que o dinheiro entrou, como nas estatísticas. */
async function creditsCsv(db: Source, period: Period) {
  const day = sql`coalesce(m.received_on, (m.created_at at time zone ${TIME_ZONE})::date)`;
  const found = await rows<{
    day: string; createdAt: string; kind: keyof typeof kindLabels; source: CreditSource; amountCents: number; erased: boolean; name: string | null; phone: string | null; reference: string | null; method: string | null; by: string | null;
  }>(db, sql`
    select ${day} as day, m.created_at as "createdAt", m.kind, m.source, m.amount_cents as "amountCents", c.id is null as erased, c.name, c.phone, o.reference, p.name as method, u.name as by
    from credit_movements m left join customers c on c.id = m.customer_id left join orders o on o.id = m.order_id left join payment_methods p on p.id = m.payment_method_id left join users u on u.id = m.user_id
    where ${day} between ${period.from}::date and ${period.to}::date order by day, m.id`);
  return toCsv(
    ["Dia", "Registado em", "Movimento", "Origem", "Valor", "Cliente", "Telemóvel", "Número do pedido", "Método de pagamento", "Registado por"],
    found.map((m) => [
      csvDate(m.day), csvDate(lisbonNow(new Date(m.createdAt)).date), csvText(kindLabels[m.kind]), csvText(sourceLabels[m.source]), csvMoney(m.amountCents),
      csvText(m.erased ? "Cliente apagado" : m.name), csvPhone(m.phone), csvText(m.reference && orderNumber(m.reference)), csvText(m.method), csvText(m.by),
    ]),
  );
}

export const exportKinds = { pedidos: ordersCsv, itens: itemsCsv, totais: totalsCsv, creditos: creditsCsv };
export type ExportKind = keyof typeof exportKinds;
export const exportName = (kind: ExportKind, { from, to }: Period) => `buefit-${kind}-${from}-a-${to}.csv`;
