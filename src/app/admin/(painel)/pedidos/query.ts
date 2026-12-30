import type { OrderFilters } from "@/db/orders";

/* Endereço da lista com estes filtros. Mudar um filtro volta à primeira página. */
export function listHref(filters: OrderFilters, patch: Partial<OrderFilters> = {}): string {
  const f = { ...filters, page: 1, ...patch };
  const params = new URLSearchParams();
  const set = (key: string, value: string | number | null) => value && params.set(key, String(value));
  set("vista", f.view === "proximos" ? null : f.view);
  set("q", f.search);
  set("estado", f.status);
  set("pagamento", f.payment);
  set("zona", f.zoneId);
  set("de", f.from);
  set("ate", f.to);
  set("aviso", f.alert);
  set("pagina", f.page > 1 ? f.page : null);
  return `/admin/pedidos${params.size ? `?${params}` : ""}`;
}
