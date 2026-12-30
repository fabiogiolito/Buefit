import { Badge } from "uizg";
import { menuStateLabels, type MenuState } from "@/lib/menu";

const colors = { rascunho: "warning", agendado: "primary", "no-site": "success", "em-entrega": "default", terminado: "default" } as const;

export function StateBadge({ state }: { state: MenuState }) {
  return <Badge color={colors[state]} variant="flat">{menuStateLabels[state]}</Badge>;
}
