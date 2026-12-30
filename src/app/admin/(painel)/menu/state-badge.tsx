import { Badge } from "uizg";
import type { MenuState } from "@/lib/menu";

const colors = { rascunho: "warning", agendado: "primary", "no-site": "success", "em-entrega": "default", terminado: "default" } as const;

export function StateBadge({ state }: { state: MenuState }) {
  const label = { rascunho: "Rascunho", agendado: "Agendado", "no-site": "No site", "em-entrega": "Em entrega", terminado: "Terminado" }[state];
  return <Badge color={colors[state]} variant="flat">{label}</Badge>;
}
