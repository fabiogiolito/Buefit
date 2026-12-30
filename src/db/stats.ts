/* Estatísticas de vendas, uma consulta por secção. A sessão verifica-se em quem chama. */
import { sql, type SQL } from "drizzle-orm";
import type { Period, Unit } from "../lib/period.ts";
import type { Db, Tx } from "./index.ts";
import { TIME_ZONE } from "../lib/dates.ts";
import { measures, neverReceived, ONLY_CREDITS, num, revenueOrders, rows, type Measures } from "./revenue.ts";

type Source = Db | Tx;

/* ---------- Totais ---------- */

export const periodTotals = async (db: Source, period: Period) =>
  (await rows<Measures>(db, sql`with o as (${revenueOrders(period)}) select ${measures} from o`))[0];

/* Se já há alguma coisa para mostrar, em qualquer data: um pedido que conte ou um carregamento de créditos. */
export const hasStarted = async (db: Source) =>
  (await rows<{ started: boolean }>(db, sql`select exists (${revenueOrders()}) or exists (select 1 from credit_movements where received_on is not null) as started`))[0].started;

/* Fora de todas as somas. `paid` são os que já estão marcados como pagos, para a equipa confirmar. */
export const neverReceivedTotals = async (db: Source, period: Period) =>
  (await rows<Measures & { paid: number }>(db, sql`
    with o as (${revenueOrders(period, neverReceived)})
    select ${measures}, ${num(sql`count(*) filter (where o.payment_status = 'pago')`)} as paid from o`))[0];

/* ---------- Ao longo do tempo ---------- */

const truncate = (unit: Unit, date: SQL) => sql`date_trunc(${{ dia: "day", semana: "week", mes: "month" }[unit]}::text, ${date}::timestamp)::date`;
/* `timestamp` sem fuso: a mudança da hora não salta nem repete dias. */
const buckets = (period: Period, unit: Unit) =>
  sql`select distinct ${truncate(unit, sql`day`)} as start from generate_series(${period.from}::timestamp, ${period.to}::timestamp, interval '1 day') as day`;

export type Bucket = Measures & { start: string };
/* Um grupo por dia, semana (a começar à segunda) ou mês, com zeros onde não houve pedidos. */
export const totalsByTime = (db: Source, period: Period, unit: Unit) => rows<Bucket>(db, sql`
  with o as (${revenueOrders(period)}), b as (${buckets(period, unit)})
  select b.start, ${measures} from b left join o on ${truncate(unit, sql`o.delivery_date`)} = b.start group by b.start order by b.start`);

export type MethodRow = Measures & { id: number | null; name: string };
/* O id é ONLY_CREDITS nos pedidos cobertos só com créditos. */
export const totalsByMethod = (db: Source, period: Period) => rows<MethodRow>(db, sql`
  with o as (${revenueOrders(period)})
  select o.method_id as id, case when o.method_id = ${ONLY_CREDITS}::int then 'Só créditos' else coalesce(m.name, 'Por combinar') end as name, ${measures}
  from o left join payment_methods m on m.id = o.method_id
  group by o.method_id, m.name order by "totalCents" desc, name`);

/* Receita por grupo de tempo e método, só onde houve. `shown` são os métodos com cor própria; os outros juntam-se em `null`.
   O método 0 é o "Por combinar". */
export const methodsByTime = (db: Source, period: Period, unit: Unit, shown: number[]) => rows<{ start: string; methodId: number | null; totalCents: number }>(db, sql`
  with o as (${revenueOrders(period)}),
    x as (select ${truncate(unit, sql`delivery_date`)} as start, revenue_cents,
      case when coalesce(method_id, 0) = any(${sql.param(shown)}::int[]) then coalesce(method_id, 0) end as method from o)
  select start, method as "methodId", ${num(sql`sum(revenue_cents)`)} as "totalCents" from x group by start, method`);

/* ---------- Carregamentos de créditos ---------- */

/* O dinheiro de créditos pagos antes, por método e pelo dia em que entrou. Nunca se soma à receita.
   O que se retirou no período vem à parte: tanto pode ser dinheiro devolvido como a correção de um engano. */
export async function creditLoads(db: Source, period: Period) {
  const methods = await rows<{ id: number; name: string; loads: number; totalCents: number }>(db, sql`
    select p.id, p.name, ${num(sql`count(*)`)} as loads, ${num(sql`sum(m.amount_cents)`)} as "totalCents" from credit_movements m join payment_methods p on p.id = m.payment_method_id
    where m.received_on between ${period.from}::date and ${period.to}::date group by p.id, p.name order by "totalCents" desc, p.name`);
  const [{ withdrawnCents }] = await rows<{ withdrawnCents: number }>(db, sql`
    select ${num(sql`-sum(amount_cents)`)} as "withdrawnCents" from credit_movements
    where kind = 'retirada' and source = 'pago_antes' and (created_at at time zone ${TIME_ZONE})::date between ${period.from}::date and ${period.to}::date`);
  return { methods, totalCents: methods.reduce((sum, m) => sum + m.totalCents, 0), withdrawnCents };
}

/* ---------- Zonas ---------- */

export type ZoneRow = Measures & { id: number; name: string; previousCents: number };
/* Com o nome gravado no pedido mais recente. As zonas que só venderam no período anterior aparecem a zero. */
export const totalsByZone = (db: Source, period: Period, previous: Period) => rows<ZoneRow>(db, sql`
  with o as (${revenueOrders(period)}), p as (${revenueOrders(previous)}),
    now as (select zone_id, (array_agg(zone_name order by delivery_date desc, id desc))[1] as name, ${measures} from o group by zone_id),
    before as (select zone_id, (array_agg(zone_name order by delivery_date desc, id desc))[1] as name, ${num(sql`sum(revenue_cents)`)} as cents from p group by zone_id)
  select zone_id as id, coalesce(now.name, before.name) as name,
    ${sql.join(["orders", "meals", "subtotalCents", "discountCents", "customerDiscountCents", "feeCents", "paidCents", "prepaidCents", "dueCents", "tradeCents", "totalCents"].map((c) => sql`${num(sql`now.${sql.identifier(c)}`)} as ${sql.identifier(c)}`), sql`, `)},
    ${num(sql`before.cents`)} as "previousCents"
  from now full join before using (zone_id) order by "totalCents" desc, name`);

/* ---------- Itens mais pedidos ---------- */

export type RankedItem = { name: string; group: string | null; quantity: number; previous: number; sizes: Record<string, number> };

/* Contam-se quantidades: os pacotes aplicam-se ao grupo, por isso não há um valor certo por prato.
   `sold` tem uma linha por item vendido e `catalog` o que está à venda, para o que ninguém pede aparecer com zero.
   Cada linha agrupa-se por `key` e mostra o nome mais recente. */
function ranking(db: Source, period: Period, previous: Period, sold: SQL, catalog?: SQL) {
  const between = (p: Period) => sql`date between ${p.from}::date and ${p.to}::date`;
  // Os dois períodos são seguidos, por isso basta ler os pedidos uma vez.
  return rows<RankedItem>(db, sql`
    with o as (${revenueOrders({ from: previous.from, to: period.to })}),
      sold as (${sold}),
      x as (select key, name, "group", size, quantity, date, id, false as listed from sold
        ${catalog ? sql`union all select key, name, "group", null, 0, null, null, true from (${catalog}) c` : sql``}),
      sizes as (select key, jsonb_object_agg(size, quantity) as sizes from
        (select key, size, sum(quantity) as quantity from x where size is not null and ${between(period)} group by key, size) s group by key)
    select (array_agg(name order by date desc nulls last, id desc))[1] as name, (array_agg("group" order by date desc nulls last, id desc))[1] as "group",
      ${num(sql`sum(quantity) filter (where ${between(period)})`)} as quantity, ${num(sql`sum(quantity) filter (where ${between(previous)})`)} as previous,
      coalesce(sizes.sizes, '{}') as sizes
    from x left join sizes using (key) group by key, sizes.sizes
    having bool_or(listed) or sum(quantity) filter (where ${between(period)}) > 0
    order by quantity desc, previous desc, name`);
}

/* Os pratos da semana agrupam-se pelo nome, porque voltam noutras semanas com outro id. As personalizadas são uma linha só. */
export const mealRanking = (db: Source, period: Period, previous: Period) => ranking(db, period, previous, sql`
  select case i.kind when 'semanal' then lower(trim(i.name)) else '' end as key, case i.kind when 'semanal' then i.name else 'Marmitas personalizadas' end as name,
    null::text as "group", i.size_name as size, i.quantity, o.delivery_date as date, i.id
  from o join order_items i on i.order_id = o.id where i.kind in ('semanal', 'propria')`);

/* Uma linha por compartimento: duas marmitas com arroz em dois compartimentos contam 4. */
export const ingredientRanking = (db: Source, period: Period, previous: Period) => ranking(db, period, previous, sql`
  select coalesce(c.ingredient_id::text, lower(c.name)) as key, c.name, c.role as "group", null::text as size, i.quantity, o.delivery_date as date, i.id
  from o join order_items i on i.order_id = o.id join order_item_components c on c.order_item_id = i.id where i.kind = 'propria'`,
  sql`select g.id::text as key, g.name, c.name as "group" from ingredients g join ingredient_categories c on c.id = g.category_id where g.active and c.active`);

export type PokePart = "tipo" | "base" | "ingrediente";
export const pokeRanking = (db: Source, period: Period, previous: Period, part: PokePart) => ranking(db, period, previous, sql`
  select coalesce(c.poke_option_id::text, lower(c.name)) as key, c.name, null::text as "group", null::text as size, i.quantity, o.delivery_date as date, i.id
  from o join order_items i on i.order_id = o.id join order_item_components c on c.order_item_id = i.id left join poke_options p on p.id = c.poke_option_id
  where i.kind = 'poke' and coalesce(p.kind::text, case lower(c.role) when 'tipo' then 'tipo' when 'base' then 'base' else 'ingrediente' end) = ${part}`,
  sql`select id::text as key, name, null::text as "group" from poke_options where active and kind::text = ${part}`);

/* Sobremesas, sopas, sumos e o que a equipa criar. Os que vêm do menu da semana agrupam-se pelo nome, como os pratos;
   os que estão à venda são os do menu que está no site: a regra de activeMenu(), em src/lib/menu.ts. */
export const extraRanking = (db: Source, period: Period, previous: Period) => ranking(db, period, previous, sql`
  select coalesce(i.product_id::text, i.category_id || ':' || lower(trim(i.name))) as key, i.name, i.category_name as "group", null::text as size, i.quantity, o.delivery_date as date, i.id
  from o join order_items i on i.order_id = o.id where i.kind = 'simples'`,
  sql`select p.id::text as key, p.name, c.name as "group" from products p join categories c on c.id = p.category_id where p.active and c.active and c.kind = 'simples' and not c.weekly
    union select c.id || ':' || lower(trim(w.name)), max(w.name), c.name from weekly_menu_items w join categories c on c.id = w.category_id
      where w.active and c.active and c.kind = 'simples' and c.weekly
        and w.menu_id = (select id from weekly_menus where status = 'publicado' and orders_from <= now() and ends_on >= (now() at time zone 'Europe/Lisbon')::date order by starts_on desc limit 1)
      group by c.id, c.name, lower(trim(w.name))`);
