"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button, Choice, Field, Input } from "uizg";
import { addDays, isDate } from "@/lib/dates";
import { orderStatuses, statusLabels, type OrderStatus } from "@/lib/orders";
import { kitchenHref } from "./query";

export function KitchenNav({ date, statuses }: { date: string; statuses: OrderStatus[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const go = (day: string, list: OrderStatus[]) => startTransition(() => router.push(kitchenHref(day, list), { scroll: false }));
  return (
    <div className="cozinha-nav" aria-busy={pending}>
      <div className="cozinha-day">
        <Button icon="chevronLeft" aria-label="Dia anterior" href={kitchenHref(addDays(date, -1), statuses)} />
        <Field label="Dia de entrega">
          <Input key={date} type="date" defaultValue={date} onChange={(e) => { if (isDate(e.target.value) && e.target.value.startsWith("20")) go(e.target.value, statuses); }} />
        </Field>
        <Button icon="chevronRight" aria-label="Dia seguinte" href={kitchenHref(addDays(date, 1), statuses)} />
        <Button icon="printer" onClick={() => window.print()}>Imprimir</Button>
      </div>
      <fieldset>
        <legend>Estados incluídos</legend>
        {orderStatuses.filter((s) => s !== "arquivado").map((s) => {
          const on = statuses.includes(s);
          return <Choice key={s} inline title={statusLabels[s]} checked={on} disabled={on && statuses.length === 1}
            onChange={() => go(date, on ? statuses.filter((x) => x !== s) : [...statuses, s])} />;
        })}
      </fieldset>
    </div>
  );
}
