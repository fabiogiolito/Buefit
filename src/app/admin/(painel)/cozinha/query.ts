import { confirmedStatuses, orderStatuses, type OrderStatus } from "@/lib/orders";

/* Só os confirmados. Os entregues também contam, para os totais não encolherem ao longo do dia; os cancelados nunca. */
const defaultStatuses: OrderStatus[] = confirmedStatuses;

export function parseStatuses(value: string): OrderStatus[] {
  const list = value.split(",");
  const chosen = orderStatuses.filter((s) => s !== "cancelado" && list.includes(s));
  return chosen.length ? chosen : defaultStatuses;
}

export function kitchenHref(date: string, statuses: OrderStatus[]): string {
  const list = orderStatuses.filter((s) => statuses.includes(s));
  return `/admin/cozinha?dia=${date}${list.join() === defaultStatuses.join() ? "" : `&estados=${list.join()}`}`;
}
