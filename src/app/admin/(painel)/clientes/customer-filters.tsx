"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { Button, Field, Input, Segmented, Select, Text, toast } from "uizg";
import type { CustomerFilters as Filters, CustomerSort } from "@/db/customers";
import { FilterBar } from "../components/filter-bar";
import { run } from "../components/save";
import { saveInactiveDays } from "./actions";
import css from "./clientes.module.css";
import { customerFields, customersHref, noCustomerFilters } from "./query";

const sorts = [
  { value: "ultima", label: "Última compra: mais recente" }, { value: "ultima-asc", label: "Última compra: mais antiga" },
  { value: "encomendas", label: "Encomendas: mais primeiro" }, { value: "encomendas-asc", label: "Encomendas: menos primeiro" },
  { value: "valor", label: "Valor: maior primeiro" }, { value: "valor-asc", label: "Valor: menor primeiro" },
  { value: "frequencia-asc", label: "Frequência: mais frequentes" }, { value: "frequencia", label: "Frequência: menos frequentes" },
];

export function CustomerFilters({ filters: applied, counts, zones }: { filters: Filters; counts: { all: number; inactive: number }; zones: { id: number; name: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  /* Os filtros vivem no URL. Aqui mudam logo, para a etiqueta não esperar pelo servidor e duas mudanças seguidas se somarem. */
  const [filters, setFilters] = useOptimistic(applied);
  const go = (patch: Partial<Filters>, replace = false) => startTransition(() => {
    const next = { ...filters, page: 1, ...patch };
    setFilters(next);
    router[replace ? "replace" : "push"](customersHref(next), { scroll: false });
  });
  return (
    <div className={css.filters} aria-busy={pending}>
      <Segmented aria-label="Mostrar" block value={filters.only ?? "todos"} onChange={(v) => go({ only: v === "todos" ? null : v as Filters["only"] })}
        items={[{ value: "todos", label: `Todos (${counts.all})` }, { value: "inativos", label: `Deixaram de comprar (${counts.inactive})` }]} />
      <FilterBar
        fields={customerFields(filters, zones)} search={filters.search} searchLabel="Procurar clientes" placeholder="Nome, empresa ou telemóvel"
        onSearch={(search, replace) => go({ search }, replace)}
        onChange={(key, value, search) => go({ search, ...({ zona: { zoneId: Number(value) || null }, creditos: { credits: value !== null }, desconto: { discount: value !== null } }[key]) })}
        onClear={() => go(noCustomerFilters)}
      />
      <div className={css.mobileSort}>
        <Field label="Ordenar por">
          <Select value={`${filters.sort}${filters.ascending ? "-asc" : ""}`} options={sorts}
            onChange={(e) => { const [sort, direction] = e.target.value.split("-"); go({ sort: sort as CustomerSort, ascending: direction === "asc" }); }} />
        </Field>
      </div>
    </div>
  );
}

/* Os dias a partir dos quais um cliente deixou de comprar. */
export function InactiveDays({ days, version }: { days: number; version: string | undefined }) {
  const [value, setValue] = useState(String(days));
  const [error, setError] = useState("");
  const [saving, startSaving] = useTransition();
  const save = () => startSaving(async () => {
    if (saving) return;
    const result = await run(() => saveInactiveDays(Number(value), version));
    setError(result.ok ? "" : result.error);
    if (result.ok) toast({ title: `Deixou de comprar: mais de ${Number(value)} dias`, color: "success" });
  });
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className={css.days}>
        <Text size="sm" as="label" htmlFor="dias-inativo">Deixou de comprar há mais de</Text>
        <Input id="dias-inativo" type="number" inputMode="numeric" min={1} max={999} value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!!error} aria-describedby={error ? "dias-erro" : undefined} />
        <Text size="sm">dias</Text>
        {value !== String(days) && <Button type="submit" aria-disabled={saving}>{saving ? "A gravar…" : "Gravar"}</Button>}
      </div>
      {error && <p id="dias-erro" role="alert" className={css.error}>{error}</p>}
    </form>
  );
}
