import type { Metadata } from "next";
import Link from "next/link";
import { asc } from "drizzle-orm";
import { Banner, Button, EmptyState, StatTile, Text } from "uizg";
import { db } from "@/db";
import { mealSizes } from "@/db/schema";
import {
  creditLoads, extraRanking, hasStarted, ingredientRanking, mealRanking, methodsByTime, neverReceivedTotals, periodTotals, pokeRanking, totalsByMethod, totalsByTime, totalsByZone,
} from "@/db/stats";
import { formatDate, lisbonNow } from "@/lib/dates";
import { formatEuro } from "@/lib/format";
import { change, defaultUnit, parsePeriod, periodDays, periodLabel, previousPeriod, unitLabel, type Period, type Unit } from "@/lib/period";
import { requireUser } from "@/server/auth";
import { DataTable } from "../components/data-table";
import { Bars, CashFlow, Rankings } from "./charts";
import css from "./estatisticas.module.css";
import { ExportMenu, PeriodPicker } from "./period-picker";

export const metadata: Metadata = { title: "Estatísticas" };

const count = (n: number) => n.toLocaleString("pt-PT");
const average = (m: { totalCents: number; orders: number }) => (m.orders ? Math.round(m.totalCents / m.orders) : 0);
const variation = (now: number, before: number) => {
  const percent = change(now, before);
  return percent === null ? "sem comparação" : `${percent > 0 ? "+" : ""}${count(percent)}%`;
};

const DAYS_BY_DAY = 92; // acima disto as barras por dia já não se distinguem
const COLORS = 8; // da paleta do uizg

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const params = await searchParams;
  const today = lisbonNow().date;
  const period = parsePeriod(params.de, params.ate, today);
  const previous = previousPeriod(period);
  const [total, before, waiting, loads] = await Promise.all([periodTotals(db, period), periodTotals(db, previous), neverReceivedTotals(db, period), creditLoads(db, period)]);

  const hasLoads = loads.totalCents > 0 || loads.withdrawnCents > 0;
  if (!total.orders && !hasLoads && !(await hasStarted(db))) return <NotStarted period={period} />;

  const tile = (label: string, now: number, old: number, format: (n: number) => string) => (
    <StatTile label={label} value={format(now)} delta={change(now, old) ?? undefined} caption={change(now, old) === null ? "Sem comparação" : `Antes: ${format(old)}`} />
  );
  return (
    <div className={css.page}>
      <div className={css.header}>
        <Text size="title" as="h1">Estatísticas</Text>
        <ExportMenu period={period} />
      </div>
      <Banner icon="info" title="O que conta como receita"
        description="Pedidos recebidos, aprovados, em preparação e entregues, pelo total com descontos e taxa de entrega, no dia de entrega. A parte paga com créditos de troca é um desconto e não conta. A parte paga com créditos pagos antes conta no dia da entrega, mas não em “Cobrado”: esse dinheiro já tinha entrado e vê-se em “Carregamentos de créditos”. Atribuir ou retirar créditos nunca muda a receita. Os arquivados ficam sempre de fora. Os criados que nunca foram recebidos aparecem à parte e não entram nas somas." />
      <PeriodPicker period={period} today={today} />
      <div>
        <Text weight="medium">{periodLabel(period)}</Text>
        <Text size="sm" tone="muted">Comparado com {periodLabel(previous)}.</Text>
        {period.to > today && <Text size="sm" tone="muted">Este período ainda não acabou: faltam os pedidos que entrarem até {formatDate(period.to, "numeric")}.</Text>}
      </div>

      <section className={css.section} aria-labelledby="resumo">
        <h2 id="resumo">Resumo</h2>
        <div className={css.tiles}>
          {tile("Receita", total.totalCents, before.totalCents, formatEuro)}
          {tile("Encomendas", total.orders, before.orders, count)}
          {tile("Marmitas", total.meals, before.meals, count)}
          {tile("Valor médio por encomenda", average(total), average(before), formatEuro)}
        </div>
        <Text size="sm" tone="muted">Já fora da receita: {formatEuro(total.discountCents)} em descontos{total.customerDiscountCents > 0 && `, dos quais ${formatEuro(total.customerDiscountCents)} de desconto do cliente,`} e {formatEuro(total.tradeCents)} em créditos de troca.</Text>
        <NeverReceived waiting={waiting} href={`/admin/pedidos?aviso=nunca-recebidos&de=${period.from}&ate=${period.to}`} />
      </section>

      {hasLoads && (
        <section className={css.section} aria-labelledby="carregamentos">
          <h2 id="carregamentos">Carregamentos de créditos</h2>
          <Text size="sm" tone="muted">Créditos pagos antes, pelo dia em que o dinheiro entrou. Não se somam à receita.</Text>
          <DataTable caption="Carregamentos de créditos por método" columns={[{ label: "Método" }, { label: "Carregamentos", numeric: true }, { label: "Valor", numeric: true }]}
            rows={[...loads.methods.map((m) => [m.name, count(m.loads), formatEuro(m.totalCents)]), ["Total", count(loads.methods.reduce((sum, m) => sum + m.loads, 0)), formatEuro(loads.totalCents)]]} />
          <Text>Dinheiro que entrou no período: {formatEuro(total.paidCents)} cobrados + {formatEuro(loads.totalCents)} em carregamentos = <strong>{formatEuro(total.paidCents + loads.totalCents)}</strong></Text>
          {loads.withdrawnCents > 0 && <Text size="sm" tone="muted">No mesmo período retiraram-se {formatEuro(loads.withdrawnCents)} de créditos pagos antes, que não estão descontados aqui.</Text>}
        </section>
      )}

      {total.orders > 0 ? <Details period={period} previous={previous} unit={parseUnit(params.agrupar, period)} />
        : hasLoads ? <Text tone="muted">Neste período não houve encomendas, só movimentos de créditos.</Text>
        : <EmptyState icon="chartColumn" title="Sem encomendas neste período" description="Escolhe outras datas em cima para ver vendas, zonas e itens mais pedidos." />}
    </div>
  );
}

/* Antes do primeiro pedido que conte, em qualquer data: sem período nem quadros a zero. */
async function NotStarted({ period }: { period: Period }) {
  const waiting = await neverReceivedTotals(db, { from: "2000-01-01", to: "2099-12-31" });
  return (
    <div className={css.page}>
      <div className={css.header}>
        <Text size="title" as="h1">Estatísticas</Text>
        <ExportMenu period={period} />
      </div>
      <NeverReceived waiting={waiting} href="/admin/pedidos?aviso=nunca-recebidos" />
      <EmptyState icon="chartColumn" title="As estatísticas começam com o primeiro pedido" description="Um pedido conta quando a equipa o marca como recebido, no dia de entrega."
        actions={<Button href="/admin/pedidos">Ver pedidos</Button>} />
    </div>
  );
}

function NeverReceived({ waiting, href }: { waiting: Awaited<ReturnType<typeof neverReceivedTotals>>; href: string }) {
  return waiting.orders > 0 && (
    <Banner color="warning"
      title={<Link className={css.link} href={href}>Criados e nunca recebidos: {waiting.orders === 1 ? "1 pedido" : `${count(waiting.orders)} pedidos`} · {formatEuro(waiting.totalCents)}</Link>}
      description={`Fora das somas.${waiting.paid ? ` ${waiting.paid === 1 ? "1 destes está marcado como pago" : `${waiting.paid} destes estão marcados como pagos`}: confirma se ${waiting.paid === 1 ? "foi recebido" : "foram recebidos"}.` : ""}`} />
  );
}

function parseUnit(asked: unknown, period: Period): Unit {
  const unit = (["dia", "semana", "mes"] as const).find((u) => u === asked) ?? defaultUnit(period);
  return unit === "dia" && periodDays(period) > DAYS_BY_DAY ? defaultUnit(period) : unit;
}

async function Details({ period, previous, unit }: { period: Period; previous: Period; unit: Unit }) {
  const methods = await totalsByMethod(db, period);
  const shown = (methods.length > COLORS ? methods.slice(0, COLORS - 1) : methods).map((m) => ({ id: m.id ?? 0, label: m.name }));
  const [time, split, days, zones, meals, ingredients, types, bases, pokeIngredients, extras, sizes] = await Promise.all([
    totalsByTime(db, period, unit), methodsByTime(db, period, unit, shown.map((m) => m.id)), totalsByTime(db, period, "dia"), totalsByZone(db, period, previous),
    mealRanking(db, period, previous), ingredientRanking(db, period, previous),
    pokeRanking(db, period, previous, "tipo"), pokeRanking(db, period, previous, "base"), pokeRanking(db, period, previous, "ingrediente"),
    extraRanking(db, period, previous), db.select({ code: mealSizes.code }).from(mealSizes).orderBy(asc(mealSizes.position), asc(mealSizes.id)),
  ]);

  const dayMonth = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;
  const series = [...shown.map((m) => ({ key: `m${m.id}`, label: m.label })), ...(shown.length < methods.length ? [{ key: "outros", label: "Outros" }] : [])];
  const splitBy = Map.groupBy(split, (s) => s.start);
  const flow = time.map(({ start, orders, paidCents, prepaidCents, dueCents, totalCents }) => ({
    label: unit === "mes" ? `${start.slice(5, 7)}/${start.slice(0, 4)}` : dayMonth(start), longLabel: unitLabel(unit, start), orders, paidCents, prepaidCents, dueCents, totalCents,
    methods: Object.fromEntries((splitBy.get(start) ?? []).map((s) => [s.methodId === null ? "outros" : `m${s.methodId}`, s.totalCents])),
  }));
  const volume = days.map((d) => ({ label: dayMonth(d.start), orders: d.orders, meals: d.meals }));
  const numeric = (...labels: string[]) => labels.map((label) => ({ label, numeric: true }));

  return (
    <>
      <section className={css.section} aria-labelledby="caixa">
        <h2 id="caixa">Fluxo de caixa</h2>
        <CashFlow rows={flow} methods={series} period={period} unit={unit} allowDays={periodDays(period) <= DAYS_BY_DAY} />
        <Text weight="medium">Por método de pagamento</Text>
        <DataTable caption="Receita por método de pagamento" columns={[{ label: "Método" }, ...numeric("Cobrado", "Créditos pagos antes", "A cobrar", "Receita")]}
          rows={methods.map((m) => [m.name, formatEuro(m.paidCents), formatEuro(m.prepaidCents), formatEuro(m.dueCents), formatEuro(m.totalCents)])} />
      </section>

      <section className={css.section} aria-labelledby="volume">
        <h2 id="volume">Volume por dia de entrega</h2>
        <div className={css.pair}>
          <Bars title="Encomendas por dia" series={[{ key: "orders", label: "Encomendas", color: "var(--color-primary)" }]} data={volume} />
          <Bars title="Marmitas por dia" series={[{ key: "meals", label: "Marmitas", color: "var(--color-primary)" }]} data={volume} />
        </div>
        <DataTable caption="Encomendas e marmitas por dia de entrega" columns={[{ label: "Dia" }, ...numeric("Encomendas", "Marmitas")]}
          rows={days.map((d) => [unitLabel("dia", d.start), count(d.orders), count(d.meals)])} />
      </section>

      <section className={css.section} aria-labelledby="zonas">
        <h2 id="zonas">Zonas</h2>
        <Bars money orientation="horizontal" title="Receita por zona" height={zones.length * 34 + 40} series={[{ key: "totalCents", label: "Receita", color: "var(--color-primary)" }]}
          data={zones.map((z) => ({ label: z.name, totalCents: z.totalCents }))} />
        <DataTable caption="Encomendas e receita por zona" columns={[{ label: "Zona" }, ...numeric("Encomendas", "Receita", "Variação", "Taxas cobradas", "Valor médio")]}
          rows={zones.map((z) => [z.name, count(z.orders), formatEuro(z.totalCents), variation(z.totalCents, z.previousCents), formatEuro(z.feeCents), z.orders ? formatEuro(average(z)) : "—"])} />
      </section>

      <section className={css.section} aria-labelledby="mais-pedidos">
        <h2 id="mais-pedidos">Itens mais pedidos</h2>
        <Rankings sizes={sizes.map((s) => s.code)} tabs={[
          { key: "marmitas", label: "Marmitas", note: "Quantidades, não euros: os pacotes aplicam-se ao grupo. Um prato que voltou noutra semana conta junto.", lists: [{ title: "Marmitas", items: meals }] },
          { key: "ingredientes", label: "Ingredientes", note: "Doses nas marmitas personalizadas: um ingrediente em dois compartimentos conta duas vezes. Os pratos do menu da semana não entram, porque não têm os ingredientes discriminados.", lists: [{ title: "Ingredientes", items: ingredients, groupLabel: "Categoria" }] },
          { key: "pokes", label: "Pokes", note: "O que está à venda e ninguém pediu aparece com 0.", lists: [{ title: "Tipos", items: types }, { title: "Bases", items: bases }, { title: "Ingredientes", items: pokeIngredients }] },
          { key: "extras", label: "Extras", note: "Sobremesas, sopas, sumos e outras categorias. O que está à venda e ninguém pediu aparece com 0.", lists: [{ title: "Extras", items: extras, groupLabel: "Categoria" }] },
        ]} />
      </section>
    </>
  );
}
