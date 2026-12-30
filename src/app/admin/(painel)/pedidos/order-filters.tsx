"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Field, Input, Segmented, Select } from "uizg";
import type { OrderFilters as Filters } from "@/db/orders";
import { orderStatuses, paymentLabels, paymentStatuses, statusLabels } from "@/lib/orders";
import styles from "./pedidos.module.css";
import { listHref } from "./query";

export function OrderFilters({ filters, zones }: { filters: Filters; zones: { id: number; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const search = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /* Os filtros vivem no URL. O campo de pesquisa acompanha-o (voltar atrás, limpar), menos enquanto se escreve. */
  useEffect(() => {
    const input = search.current;
    if (input && document.activeElement !== input) input.value = filters.search;
  }, [filters.search]);
  useEffect(() => {
    const sync = () => { if (search.current) search.current.value = new URLSearchParams(location.search).get("q") ?? ""; };
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      clearTimeout(timer.current);
    };
  }, []);

  const go = (patch: Partial<Filters>, replace = false) => {
    clearTimeout(timer.current);
    const href = listHref({ ...filters, search: search.current?.value.trim() ?? filters.search }, patch);
    startTransition(() => (replace ? router.replace(href, { scroll: false }) : router.push(href, { scroll: false })));
  };
  const submitSearch = () => {
    const value = search.current?.value.trim() ?? "";
    if (value !== filters.search) go({ alert: null }, !!filters.search);
  };
  const clear = () => {
    if (search.current) search.current.value = "";
    go({ search: "", status: null, payment: null, zoneId: null, from: null, to: null, alert: null });
  };

  const active = [filters.status, filters.payment, filters.zoneId, filters.from, filters.to].filter(Boolean).length;
  const replacesView = !!(filters.from || filters.to) && filters.view !== "arquivados";
  return (
    <div className={styles.filters} aria-busy={pending}>
      <Segmented
        aria-label="Vista"
        block
        className={styles.views}
        items={[{ value: "proximos", label: "Próximos" }, { value: "anteriores", label: "Anteriores" }, { value: "arquivados", label: "Arquivados" }]}
        value={filters.search || filters.alert || replacesView ? "" : filters.view}
        onChange={(view) => {
          if (search.current) search.current.value = "";
          go({ view: view as Filters["view"], search: "", from: null, to: null, alert: null, status: view === "arquivados" ? null : filters.status });
        }}
      />
      <form role="search" className={styles.search} onSubmit={(e) => { e.preventDefault(); submitSearch(); }}>
        <Input
          ref={search} type="search" icon="search" enterKeyHint="search" autoComplete="off" aria-label="Procurar em todos os pedidos" placeholder="Número, nome ou telemóvel"
          defaultValue={filters.search}
          onChange={() => { clearTimeout(timer.current); timer.current = setTimeout(submitSearch, 350); }}
        />
      </form>
      <Button className={styles.toggle} icon="slidersHorizontal" aria-expanded={open} aria-controls="filtros" onClick={() => setOpen(!open)}>
        Filtros{active > 0 && ` (${active})`}
      </Button>
      <div id="filtros" role="group" aria-label="Filtros" className={styles.panel} data-open={open}>
        {(filters.view !== "arquivados" || filters.search) && (
          <Field label="Estado">
            <Select value={filters.status ?? ""} onChange={(e) => go({ status: (e.target.value || null) as Filters["status"] })}
              options={[{ value: "", label: "Todos" }, ...orderStatuses.filter((s) => s !== "arquivado").map((s) => ({ value: s, label: statusLabels[s] }))]} />
          </Field>
        )}
        <Field label="Pagamento">
          <Select value={filters.payment ?? ""} onChange={(e) => go({ payment: (e.target.value || null) as Filters["payment"] })}
            options={[{ value: "", label: "Todos" }, ...paymentStatuses.map((s) => ({ value: s, label: paymentLabels[s] }))]} />
        </Field>
        <Field label="Zona">
          <Select value={filters.zoneId ?? ""} onChange={(e) => go({ zoneId: Number(e.target.value) || null })}
            options={[{ value: "", label: "Todas" }, ...zones.map((z) => ({ value: String(z.id), label: z.name }))]} />
        </Field>
        {/* Ao sair do campo e não a cada tecla: escrever um ano passa por datas a meio. */}
        <Field label="Entrega de">
          <Input key={`de${filters.from}`} type="date" defaultValue={filters.from ?? ""} max={filters.to ?? undefined}
            onBlur={(e) => { if (e.target.value !== (filters.from ?? "")) go({ from: e.target.value || null, alert: null }); }} />
        </Field>
        <Field label="Até">
          <Input key={`ate${filters.to}`} type="date" defaultValue={filters.to ?? ""} min={filters.from ?? undefined}
            onBlur={(e) => { if (e.target.value !== (filters.to ?? "")) go({ to: e.target.value || null, alert: null }); }} />
        </Field>
        {active > 0 && <Button variant="ghost" icon="x" onClick={clear}>Limpar</Button>}
      </div>
    </div>
  );
}
