import type { CustomerFilters } from "@/db/customers";

/* Endereço da lista com estes filtros. Mudar um filtro volta à primeira página. */
export function customersHref(filters: CustomerFilters, patch: Partial<CustomerFilters> = {}): string {
  const f = { ...filters, page: 1, ...patch };
  const params = new URLSearchParams();
  if (f.search) params.set("q", f.search);
  if (f.sort !== "ultima") params.set("ordem", f.sort);
  if (f.ascending) params.set("sentido", "asc");
  if (f.inactive) params.set("filtro", "inativos");
  if (f.page > 1) params.set("pagina", String(f.page));
  return `/admin/clientes${params.size ? `?${params}` : ""}`;
}

/* 14.2 → 'a cada 14 dias' */
export const frequency = (everyDays: number | null) => {
  if (everyDays === null) return "—";
  const days = Math.round(everyDays);
  return days === 1 ? "todos os dias" : `a cada ${days} dias`;
};
export const ordersLabel = (n: number) => `${n} ${n === 1 ? "encomenda" : "encomendas"}`;
export const waitingLabel = (n: number) => `${n} ${n === 1 ? "pedido" : "pedidos"} por receber`;
export const inactiveLabel = (days: number) => `Sem comprar há ${days} dias`;
