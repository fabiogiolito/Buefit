import type { FilterField } from "@/lib/filters";
import type { ItemState } from "../components/actions";

/* tab e list podem já não existir: quem mostra escolhe o primeiro. */
export type CatalogFilters = { tab: string; list: string; search: string; state: ItemState | null; unconfirmed: boolean };
const states: { value: ItemState; label: string }[] = [{ value: "ativo", label: "Ativo" }, { value: "escondido", label: "Escondido" }, { value: "arquivado", label: "Arquivado" }];

export function parseCatalogFilters(params: URLSearchParams): CatalogFilters {
  const get = (key: string) => params.get(key)?.trim().slice(0, 100) ?? "";
  return {
    tab: get("separador") || "marmitas", list: get("lista"), search: get("q"),
    state: states.find((s) => s.value === get("estado"))?.value ?? null, unconfirmed: get("alergeneos") === "por-confirmar",
  };
}

/* Endereço com estes filtros. Os parâmetros que não são daqui ficam como estavam. */
export function catalogHref(current: string, f: CatalogFilters): string {
  const params = new URLSearchParams(current);
  const values = { separador: f.tab === "marmitas" ? "" : f.tab, lista: f.list, q: f.search, estado: f.state, alergeneos: f.unconfirmed ? "por-confirmar" : "" };
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value); else params.delete(key);
  return `/admin/catalogo${params.size ? `?${params}` : ""}`;
}

export const catalogFields = (f: CatalogFilters): FilterField[] => [
  { key: "estado", label: "Estado", icon: "eye", value: f.state, options: states },
  { key: "alergeneos", label: "Alergéneos por confirmar", icon: "triangleAlert", value: f.unconfirmed ? "por-confirmar" : null },
];
