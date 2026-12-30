import { Badge } from "uizg";
import type { MenuState } from "@/lib/menu";

const colors = { rascunho: "warning", agendado: "primary", "no-site": "success", terminado: "default" } as const;

export function StateBadge({ state }: { state: MenuState }) {
  const label = { rascunho: "Rascunho", agendado: "Agendado", "no-site": "No site", terminado: "Terminado" }[state];
  return <Badge color={colors[state]} variant="flat">{label}</Badge>;
}
