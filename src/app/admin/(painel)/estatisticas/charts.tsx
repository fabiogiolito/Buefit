"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BarChart, Collapsible, EmptyState, Segmented, Tabs, TabPanel, Text, type BarChartProps } from "uizg";
import type { RankedItem } from "@/db/stats";
import { formatEuro } from "@/lib/format";
import type { Period, Unit } from "@/lib/period";
import { DataTable } from "../components/data-table";
import css from "./estatisticas.module.css";
import { statsHref } from "./query";

/* Os eixos das contagens não mostram meios pedidos. */
const formatCount = (n: number) => (Number.isInteger(n) ? n.toLocaleString("pt-PT") : "");

/* '1000 €' em vez de '1000,00 €': os eixos não cabiam no telemóvel. A tabela traz sempre os cêntimos. */
const formatAxis = (cents: number) => formatEuro(cents).replace(",00", "");

type Props = Pick<BarChartProps, "data" | "series" | "title" | "stacked" | "orientation" | "height"> & { money?: boolean };
/* A tabela a seguir a cada gráfico já dá os números, por isso não se usa a escondida do uizg.
   As funções de formato não passam do servidor para o browser: daí este componente. */
export const Bars = ({ money, ...props }: Props) => <BarChart index="label" table={false} formatter={money ? formatAxis : formatCount} {...props} />;

export type FlowRow = { label: string; longLabel: string; orders: number; paidCents: number; prepaidCents: number; dueCents: number; totalCents: number; methods: Record<string, number> };

export function CashFlow({ rows, methods, period, unit, allowDays }: { rows: FlowRow[]; methods: { key: string; label: string }[]; period: Period; unit: Unit; allowDays: boolean }) {
  const router = useRouter();
  const [split, setSplit] = useState("estado");
  const [bars, setBars] = useState("empilhadas");
  const byStatus = split === "estado";
  const series = byStatus
    ? [{ key: "paidCents", label: "Cobrado", color: "var(--color-primary)" }, { key: "prepaidCents", label: "Créditos pagos antes", color: "var(--chart-2)" }, { key: "dueCents", label: "A cobrar", color: "var(--chart-4)" }]
    : methods;
  const cents = (row: FlowRow, key: string) => (byStatus ? row[key as "paidCents" | "prepaidCents" | "dueCents"] : row.methods[key] ?? 0);
  return (
    <>
      <div className={css.controls}>
        <Segmented aria-label="Agrupar por" value={unit} onChange={(u) => router.replace(statsHref(period, u as Unit), { scroll: false })}
          items={[{ value: "dia", label: "Dia", disabled: !allowDays }, { value: "semana", label: "Semana" }, { value: "mes", label: "Mês" }]} />
        <Segmented aria-label="Dividir por" value={split} onChange={setSplit} items={[{ value: "estado", label: "Estado" }, { value: "metodo", label: "Método" }]} />
        <Segmented aria-label="Barras" value={bars} onChange={setBars} items={[{ value: "empilhadas", label: "Empilhadas" }, { value: "lado", label: "Lado a lado" }]} />
      </div>
      <Bars money stacked={bars === "empilhadas"} title={byStatus ? "Receita: cobrada, em créditos pagos antes e a cobrar" : "Receita por método de pagamento"} series={series}
        data={rows.map((row) => ({ label: row.label, ...Object.fromEntries(series.map((s) => [s.key, cents(row, s.key)])) }))} />
      {unit !== "dia" && <Text size="sm" tone="muted">Nas pontas, {unit === "semana" ? "as semanas" : "os meses"} só contam os dias dentro do período.</Text>}
      <Collapsible title="Ver em tabela">
      <DataTable caption={`Receita por ${{ dia: "dia", semana: "semana", mes: "mês" }[unit]}`}
        columns={[{ label: { dia: "Dia", semana: "Semana", mes: "Mês" }[unit] }, ...[...series.map((s) => s.label), "Receita"].map((label) => ({ label, numeric: true }))]}
        rows={rows.map((row) => [row.longLabel, ...series.map((s) => formatEuro(cents(row, s.key))), formatEuro(row.totalCents)])} />
      </Collapsible>
    </>
  );
}

type Ranking = { title: string; items: RankedItem[]; groupLabel?: string };
export type RankingTab = { key: string; label: string; note?: string; lists: Ranking[] };

const SHOWN = 10;

export function Rankings({ tabs, sizes }: { tabs: RankingTab[]; sizes: string[] }) {
  const [tab, setTab] = useState(tabs[0].key);
  const [order, setOrder] = useState("mais");
  const { lists, note } = tabs.find((x) => x.key === tab)!;
  return (
    <>
      <Tabs id="itens" aria-label="Tipo de item" value={tab} onChange={setTab} items={tabs.map(({ key, label }) => ({ value: key, label }))} />
      <TabPanel tabsId="itens" value={tab} className={css.stack}>
        <Segmented className={css.start} aria-label="Ordem" value={order} onChange={setOrder} items={[{ value: "mais", label: "Mais pedidos" }, { value: "menos", label: "Menos pedidos" }]} />
        {note && <Text size="sm" tone="muted">{note}</Text>}
        {lists.map((list) => <RankingList key={list.title} {...list} least={order === "menos"} sizes={sizes} />)}
      </TabPanel>
    </>
  );
}

function RankingList({ title, items, groupLabel, least, sizes }: Ranking & { least: boolean; sizes: string[] }) {
  const sorted = least ? items.toSorted((a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name, "pt")) : items;
  const shown = sorted.slice(0, SHOWN);
  // Só os tamanhos vendidos, pela ordem do catálogo; um que já lá não esteja vai para o fim.
  const used = [...new Set([...sizes, ...items.flatMap((i) => Object.keys(i.sizes))])].filter((s) => items.some((i) => i.sizes[s]));
  if (!items.length) return <EmptyState size="sm" icon="chartColumn" title={`${title}: nada vendido`} description="Escolhe outras datas em cima." />;
  return (
    <div className={css.stack}>
      <Bars orientation="horizontal" title={`${title}: ${shown.length < items.length ? `os ${SHOWN} ` : ""}${least ? "menos" : "mais"} pedidos`} height={shown.length * 34 + 40}
        series={[{ key: "quantity", label: "Quantidade", color: "var(--color-primary)" }]} data={shown.map((i) => ({ label: i.name, quantity: i.quantity }))} />
      <Collapsible title={<>Ver {items.length > SHOWN ? `os ${items.length}` : ""} em tabela<span className="visually-hidden">: {title}</span></>}>
      <DataTable caption={`${title}, ${least ? "dos menos para os mais" : "dos mais para os menos"} pedidos`}
        columns={[{ label: "Nome" }, ...(groupLabel ? [{ label: groupLabel }] : []), ...[...used, "Quantidade", "Período anterior"].map((label) => ({ label, numeric: true }))]}
        rows={sorted.map((i) => [i.name, ...(groupLabel ? [i.group] : []), ...used.map((s) => formatCount(i.sizes[s] ?? 0)), formatCount(i.quantity), formatCount(i.previous)])} />
      </Collapsible>
    </div>
  );
}
