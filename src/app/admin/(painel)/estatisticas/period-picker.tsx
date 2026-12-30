"use client";

import { useRouter } from "next/navigation";
import { Button, DateRangePicker, Dropdown, ListItem, toast } from "uizg";
import { MAX_DAYS, periodDays, presets, type Period } from "@/lib/period";
import { statsHref } from "./query";
import css from "./estatisticas.module.css";

/* O calendário trabalha com Date local; no URL e no servidor é sempre 'AAAA-MM-DD'. */
const toDate = (date: string) => { const [y, m, d] = date.split("-").map(Number); return new Date(y, m - 1, d); };
const toText = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function PeriodPicker({ period, today }: { period: Period; today: string }) {
  const router = useRouter();
  const pick = (next: Period) => {
    if (periodDays(next) > MAX_DAYS) return void toast({ title: "Escolhe no máximo cinco anos", color: "warning" });
    router.push(statsHref(next));
  };
  const options = presets(today);
  const current = options.find((o) => o.period.from === period.from && o.period.to === period.to);
  return (
    <nav aria-label="Período" className={css.period}>
      {options.map((o) => <Button key={o.key} size="sm" href={statsHref(o.period)} variant={o === current ? "fill" : "default"} color={o === current ? "primary" : undefined} active={o === current}>{o.label}</Button>)}
      <DateRangePicker
        key={`${period.from}${period.to}`} size="sm" aria-label="Período personalizado" locale="pt-PT" weekStartsOn={1} months={1} placeholder="Escolher datas"
        format={{ day: "2-digit", month: "2-digit", year: "numeric" }}
        value={{ start: toDate(period.from), end: toDate(period.to) }} onChange={({ start, end }) => pick({ from: toText(start), to: toText(end) })}
      />
    </nav>
  );
}

const files = [
  { kind: "pedidos", label: "Pedidos", description: "Uma linha por pedido, com os contactos" },
  { kind: "itens", label: "Itens", description: "Uma linha por item" },
  { kind: "totais", label: "Totais", description: "Por dia, mês, método e zona" },
  { kind: "creditos", label: "Créditos", description: "Uma linha por movimento, com os contactos" },
];

/* A resposta traz Content-Disposition: attachment, por isso a página não sai do sítio. Não é uma página do Next. */
const download = (kind: string, { from, to }: Period) => window.location.assign(new URL(`/admin/exportar/${kind}?de=${from}&ate=${to}`, window.location.origin));

export function ExportMenu({ period }: { period: Period }) {
  return (
    <Dropdown label="Exportar CSV" icon="download" align="right" menuSize="md">
      {files.map(({ kind, label, description }) => (
        <ListItem key={kind} label={label} description={description} onClick={() => download(kind, period)} />
      ))}
    </Dropdown>
  );
}
