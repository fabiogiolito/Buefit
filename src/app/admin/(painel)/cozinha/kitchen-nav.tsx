"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button, Choice } from "uizg";
import type { DeliverySummary } from "@/lib/delivery";
import { orderStatuses, statusLabels, type OrderStatus } from "@/lib/orders";
import { DeliveryPicker } from "../components/delivery-picker";
import { kitchenHref } from "./query";

export function KitchenNav({ deliveries, date, today, statuses }: { deliveries: DeliverySummary[]; date: string; today: string; statuses: OrderStatus[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className="cozinha-nav" aria-busy={pending}>
      <DeliveryPicker deliveries={deliveries} date={date} today={today} href={(day) => kitchenHref(day!, statuses)}>
        <Button icon="printer" onClick={() => window.print()}>Imprimir</Button>
      </DeliveryPicker>
      <fieldset>
        <legend>Estados incluídos</legend>
        {orderStatuses.filter((s) => s !== "arquivado").map((s) => {
          const on = statuses.includes(s);
          return <Choice key={s} inline title={statusLabels[s]} checked={on} disabled={on && statuses.length === 1}
            onChange={() => startTransition(() => router.push(kitchenHref(date, on ? statuses.filter((x) => x !== s) : [...statuses, s]), { scroll: false }))} />;
        })}
      </fieldset>
    </div>
  );
}
