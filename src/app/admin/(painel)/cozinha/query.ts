import { orderStatuses, type OrderStatus } from "@/lib/orders";

/* Só os confirmados. Os entregues também contam, para os totais não encolherem ao longo do dia; os arquivados nunca. */
export const defaultStatuses: OrderStatus[] = ["aprovado", "em_preparacao", "entregue"];

/* Os que a equipa ainda não aprovou. */
export const waitingStatuses: OrderStatus[] = ["criado", "recebido"];

export function parseStatuses(value: string): OrderStatus[] {
  const list = value.split(",");
  const chosen = orderStatuses.filter((s) => s !== "arquivado" && list.includes(s));
  return chosen.length ? chosen : defaultStatuses;
}

export function kitchenHref(date: string, statuses: OrderStatus[]): string {
  const list = orderStatuses.filter((s) => statuses.includes(s));
  return `/admin/cozinha?dia=${date}${list.join() === defaultStatuses.join() ? "" : `&estados=${list.join()}`}`;
}
