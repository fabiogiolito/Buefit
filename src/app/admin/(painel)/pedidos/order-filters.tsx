"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { Button, Field, Input, Segmented } from "uizg";
import type { OrderFilters as Filters } from "@/db/orders";
import type { DeliverySummary } from "@/lib/delivery";
import { DeliveryPicker } from "../components/delivery-picker";
import { FilterBar } from "../components/filter-bar";
import bar from "../components/filter-bar.module.css";
import styles from "./pedidos.module.css";
import { listHref, noOrderFilters, orderFields } from "./query";

type Props = {
  filters: Filters;
  zones: { id: number; name: string }[];
  /* As entregas que se podem escolher no kanban, e a que está aberta. */
  board: { deliveries: DeliverySummary[]; day: string; today: string } | null;
};

export function OrderFilters({ filters: applied, zones, board }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  /* Os filtros vivem no URL. Aqui mudam logo, para a etiqueta não esperar pelo servidor e duas mudanças seguidas se somarem. */
  const [filters, setFilters] = useOptimistic(applied);

  const go = (patch: Partial<Filters>, replace = false) => startTransition(() => {
    const next = { ...filters, page: 1, ...patch };
    setFilters(next);
    router[replace ? "replace" : "push"](listHref(next), { scroll: false });
  });
  const change = (key: string, value: string | null, search: string) => {
    const [from, to] = key === "entrega" ? (value ?? "/").split("/").map((date) => date || null) : [];
    const patch = {
      estado: { status: value }, pagamento: { payment: value }, zona: { zoneId: Number(value) || null }, entrega: { from, to },
      aviso: { alert: value, ...(value && { search: "" }) }, // um aviso não se junta à pesquisa
    }[key] as Partial<Filters>;
    go({ ...(search !== filters.search && { search, alert: null }), ...patch });
  };

  const replacesView = !!(filters.from || filters.to) && filters.view !== "cancelados";
  return (
    <div className={styles.filters} aria-busy={pending}>
      <Segmented
        aria-label="Mostrar em"
        block
        items={[{ value: "lista", label: "Lista", icon: "list" }, { value: "kanban", label: "Kanban", icon: "columns" }]}
        value={filters.board ? "kanban" : "lista"}
        onChange={(mode) => go({ view: "proximos", status: null, from: null, to: null, alert: null, day: null, board: mode === "kanban" })}
      />
      {board ? <DeliveryPicker all deliveries={board.deliveries} date={board.day} today={board.today} href={(day) => listHref(filters, { day })} /> : <Segmented
        aria-label="Vista"
        block
        items={[{ value: "proximos", label: "Próximos" }, { value: "anteriores", label: "Anteriores" }, { value: "cancelados", label: "Cancelados" }]}
        value={filters.search || filters.alert || replacesView ? "" : filters.view}
        onChange={(view) => go({ view: view as Filters["view"], search: "", from: null, to: null, alert: null, status: view === "cancelados" ? null : filters.status })}
      />}
      {/* A chave esquece o que se estava a escrever ao mudar de vista. */}
      <FilterBar
        key={filters.board ? "kanban" : filters.view} fields={orderFields(filters, zones)} search={filters.search}
        searchLabel={!filters.board ? "Procurar em todos os pedidos" : filters.day === "todos" ? "Procurar nas próximas entregas" : "Procurar nesta entrega"} placeholder="Número, nome, empresa ou telemóvel"
        editors={{ entrega: (apply) => <Dates from={filters.from} to={filters.to} apply={apply} /> }}
        onSearch={(search, replace) => go({ search, alert: null }, replace)} onChange={change} onClear={() => go(noOrderFilters)}
      />
    </div>
  );
}

/* Só conta ao aplicar: escrever um ano passa por datas a meio. */
function Dates({ from, to, apply }: { from: string | null; to: string | null; apply: (value: string | null) => void }) {
  return (
    <form className={bar.dates} onSubmit={(e) => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      let [first, last] = ["de", "ate"].map((name) => String(form.get(name))).map((date) => (date.startsWith("20") ? date : ""));
      if (first && last && first > last) [first, last] = [last, first];
      apply(first || last ? `${first}/${last}` : null);
    }}>
      <Field label="De"><Input type="date" name="de" defaultValue={from ?? ""} /></Field>
      <Field label="Até"><Input type="date" name="ate" defaultValue={to ?? ""} /></Field>
      <Button type="submit" variant="fill" color="primary">Aplicar</Button>
    </form>
  );
}
