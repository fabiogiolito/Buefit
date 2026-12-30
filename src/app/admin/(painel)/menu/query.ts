import type { FilterField } from "@/lib/filters";
import { menuStateLabels, type MenuState } from "@/lib/menu";

export type MenuFilters = { search: string; state: MenuState | null };
const states = Object.keys(menuStateLabels) as MenuState[];

export const parseMenuFilters = (params: URLSearchParams): MenuFilters =>
  ({ search: params.get("q")?.trim().slice(0, 100) ?? "", state: states.find((s) => s === params.get("estado")) ?? null });

/* Endereço com estes filtros. Os parâmetros que não são daqui ficam como estavam. */
export function menuHref(current: string, { search, state }: MenuFilters): string {
  const params = new URLSearchParams(current);
  for (const [key, value] of [["q", search], ["estado", state]] as const) if (value) params.set(key, value); else params.delete(key);
  return `/admin/menu${params.size ? `?${params}` : ""}`;
}

export const menuFields = ({ state }: MenuFilters): FilterField[] =>
  [{ key: "estado", label: "Estado", icon: "circleDot", value: state, options: states.map((s) => ({ value: s, label: menuStateLabels[s] })) }];
