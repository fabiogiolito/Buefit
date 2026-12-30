import { Badge } from "uizg";
import { formatDate } from "@/lib/dates";
import type { MenuState } from "@/lib/menu";

const colors = { rascunho: "warning", agendado: "primary", "no-site": "success", terminado: "default" } as const;

export function StateBadge({ state, startsOn }: { state: MenuState; startsOn: string }) {
  const label = { rascunho: "Rascunho", agendado: `Agendado: entra ${formatDate(startsOn, "short")}`, "no-site": "No site", terminado: "Terminado" }[state];
  return <Badge color={colors[state]} variant="flat">{label}</Badge>;
}
