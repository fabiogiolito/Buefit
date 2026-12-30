import { orderStatuses, type OrderStatus } from "@/lib/orders";

/* Os criados ficam de fora até a equipa os receber; os arquivados nunca contam. */
export const defaultStatuses: OrderStatus[] = ["recebido", "aprovado", "em_preparacao", "entregue"];

export function parseStatuses(value: string): OrderStatus[] {
  const list = value.split(",");
  const chosen = orderStatuses.filter((s) => s !== "arquivado" && list.includes(s));
  return chosen.length ? chosen : defaultStatuses;
}

export function kitchenHref(date: string, statuses: OrderStatus[]): string {
  const list = orderStatuses.filter((s) => statuses.includes(s));
  return `/admin/cozinha?dia=${date}${list.join() === defaultStatuses.join() ? "" : `&estados=${list.join()}`}`;
}
