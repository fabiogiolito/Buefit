"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { Button, Field, Input, Select } from "uizg";
import { isDay, shortDay } from "@/lib/dates";
import type { DeliverySummary } from "@/lib/delivery";
import css from "./delivery-picker.module.css";

const OTHER = "outra";
const ALL = "todos";
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/* 'Segunda, 4 jan · 12 pedidos · 48 marmitas · 2 por confirmar' · 'Quarta, 6 jan · sem pedidos' */
const label = (d: DeliverySummary, today: string) => [
  shortDay(d.date, today), d.orders ? count(d.orders, "pedido", "pedidos") : !d.unconfirmed && "sem pedidos", d.meals > 0 && count(d.meals, "marmita", "marmitas"), d.unconfirmed > 0 && `${d.unconfirmed} por confirmar`, !d.delivers && "sem entregas",
].filter(Boolean).join(" · ");

type Props = {
  deliveries: DeliverySummary[]; // de readDeliveries()
  date: string; // com `all`, também "todos"
  today: string;
  href: (date: string) => string;
  all?: boolean; // junta "Todas as próximas entregas"
};

/* Escolher a entrega, na cozinha e no kanban dos pedidos. O dia está no endereço. */
export function DeliveryPicker({ deliveries, date, today, href, all }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(date);
  const [other, setOther] = useState(false);
  const go = (next: string) => startTransition(() => {
    setShown(next);
    router.push(href(next), { scroll: false });
  });
  const choose = (value: string) => {
    setOther(value === OTHER);
    if (value !== OTHER) go(value);
  };
  const one = shown !== ALL;
  const previous = one && deliveries.findLast((d) => d.date < shown)?.date;
  const next = one && deliveries.find((d) => d.date > shown)?.date;
  const options = deliveries.map((d) => ({ value: d.date, label: label(d, today) }));
  if (one && !deliveries.some((d) => d.date === shown)) options.push({ value: shown, label: shortDay(shown, today) }); // ainda a carregar, ou não há nenhuma entrega
  return (
    <div className={css.picker} aria-busy={pending}>
      <div className={css.select} data-delivery-picker="">
        <Field label="Entrega">
          <Select block value={shown} onChange={(e) => choose(e.target.value)}
            options={[...(all ? [{ value: ALL, label: "Todas as próximas entregas" }] : []), ...options.sort((a, b) => (a.value < b.value ? -1 : 1)), { value: OTHER, label: "Outra data…" }]} />
        </Field>
      </div>
      {other && (
        <Field label="Data">
          <Input autoFocus type="date" defaultValue={one ? date : ""} onChange={(e) => { if (isDay(e.target.value)) go(e.target.value); }} />
        </Field>
      )}
      <Button icon="chevronLeft" aria-label="Entrega anterior" aria-disabled={!previous} onClick={() => previous && choose(previous)} />
      <Button icon="chevronRight" aria-label="Entrega seguinte" aria-disabled={!next} onClick={() => next && choose(next)} />
    </div>
  );
}
