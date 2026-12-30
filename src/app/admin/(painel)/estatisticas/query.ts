import type { Period, Unit } from "@/lib/period";

export const statsHref = ({ from, to }: Period, unit?: Unit) => `/admin/estatisticas?de=${from}&ate=${to}${unit ? `&agrupar=${unit}` : ""}`;
