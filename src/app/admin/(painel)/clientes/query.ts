import type { CustomerFilters } from "@/db/customers";
import type { FilterField } from "@/lib/filters";

/* Endereço da lista com estes filtros. Mudar um filtro volta à primeira página. */
export function customersHref(filters: CustomerFilters, patch: Partial<CustomerFilters> = {}): string {
  const f = { ...filters, page: 1, ...patch };
  const params = new URLSearchParams();
  if (f.search) params.set("q", f.search);
  if (f.sort !== "ultima") params.set("ordem", f.sort);
  if (f.ascending) params.set("sentido", "asc");
  if (f.only) params.set("filtro", f.only);
  if (f.credits) params.set(f.only ? "creditos" : "filtro", f.only ? "sim" : "creditos"); // ver parseCustomerFilters()
  if (f.discount) params.set("desconto", "sim");
  if (f.zoneId) params.set("zona", String(f.zoneId));
  if (f.page > 1) params.set("pagina", String(f.page));
  return `/admin/clientes${params.size ? `?${params}` : ""}`;
}

/* 'Limpar' tira a pesquisa e os filtros, e mantém a vista e a ordem. */
export const noCustomerFilters = { search: "", zoneId: null, credits: false, discount: false } satisfies Partial<CustomerFilters>;

export const customerFields = (f: CustomerFilters, zones: { id: number; name: string }[]): FilterField[] => [
  { key: "zona", label: "Zona", icon: "mapPin", value: f.zoneId ? String(f.zoneId) : null, options: zones.map((z) => ({ value: String(z.id), label: z.name })) },
  { key: "creditos", label: "Com créditos", icon: "coins", value: f.credits ? "sim" : null },
  { key: "desconto", label: "Com desconto", icon: "percent", value: f.discount ? "sim" : null },
];

export const discountLabel = (percent: number) => `${percent}% de desconto`;
/* 14.2 → 'a cada 14 dias' */
export const frequency = (everyDays: number | null) => {
  if (everyDays === null) return "—";
  const days = Math.round(everyDays);
  return days === 1 ? "todos os dias" : `a cada ${days} dias`;
};
export const ordersLabel = (n: number) => `${n} ${n === 1 ? "encomenda" : "encomendas"}`;
export const waitingLabel = (n: number) => `${n} ${n === 1 ? "pedido" : "pedidos"} por confirmar`;
export const inactiveLabel = (days: number) => `Sem comprar há ${days} dias`;
