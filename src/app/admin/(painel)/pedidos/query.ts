import type { OrderFilters } from "@/db/orders";
import { formatRange } from "@/lib/dates";
import type { FilterField } from "@/lib/filters";
import { orderStatuses, paymentLabels, paymentStatuses, statusLabels } from "@/lib/orders";

/* Endereço da lista, ou do kanban, com estes filtros. Mudar um filtro volta à primeira página. */
export function listHref(filters: OrderFilters, patch: Partial<OrderFilters> = {}): string {
  const f = { ...filters, page: 1, ...patch };
  const params = new URLSearchParams();
  const set = (key: string, value: string | number | null) => value && params.set(key, String(value));
  if (f.board) {
    set("modo", "kanban");
    set("dia", f.day);
  } else set("vista", f.view === "proximos" ? null : f.view);
  set("q", f.search);
  if (!f.board) set("estado", f.status);
  set("pagamento", f.payment);
  set("zona", f.zoneId);
  if (!f.board) {
    set("de", f.from);
    set("ate", f.to);
    set("aviso", f.alert);
    set("pagina", f.page > 1 ? f.page : null);
  }
  return `/admin/pedidos${params.size ? `?${params}` : ""}`;
}

/* 'Limpar' tira a pesquisa e os filtros, e mantém a vista e, no kanban, a entrega. */
export const noOrderFilters = { search: "", status: null, payment: null, zoneId: null, from: null, to: null, alert: null } satisfies Partial<OrderFilters>;

function datesText(from: string | null, to: string | null): string | undefined {
  if (from && to) return formatRange(from, to, from.slice(0, 4) !== to.slice(0, 4));
  return from ? `desde ${formatRange(from, from)}` : to ? `até ${formatRange(to, to)}` : undefined;
}

/* O valor da entrega é 'de/até', com um dos lados vazio quando falta. */
export function orderFields(f: OrderFilters, zones: { id: number; name: string }[]): FilterField[] {
  const fields: FilterField[] = [
    // Nos cancelados sem pesquisa a consulta ignora o estado.
    ...(f.view !== "cancelados" || f.search || f.alert ? [{
      key: "estado", label: "Estado", icon: "circleDot", value: f.status, options: orderStatuses.filter((s) => s !== "cancelado").map((s) => ({ value: s, label: statusLabels[s] })),
    } as const] : []),
    { key: "pagamento", label: "Pagamento", icon: "wallet", value: f.payment, options: paymentStatuses.map((s) => ({ value: s, label: paymentLabels[s] })) },
    { key: "zona", label: "Zona", icon: "mapPin", value: f.zoneId ? String(f.zoneId) : null, options: zones.map((z) => ({ value: String(z.id), label: z.name })) },
    { key: "entrega", label: "Entrega", icon: "calendarDays", value: f.from || f.to ? `${f.from ?? ""}/${f.to ?? ""}` : null, text: datesText(f.from, f.to) },
    { key: "aviso", label: "Aviso", icon: "triangleAlert", value: f.alert, options: [{ value: "por-confirmar", label: "Por confirmar" }, { value: "por-fechar", label: "Por fechar" }, { value: "avisos-falhados", label: "Avisos que falharam" }] },
  ];
  // No kanban, as colunas e o seletor da entrega já tratam do resto.
  return f.board ? fields.filter((field) => field.key === "pagamento" || field.key === "zona") : fields;
}
