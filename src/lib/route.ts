/* Rota de um dia de entregas: a ordem dos pedidos confirmados e o que se mostra de cada um. */
import type { CategoryKind } from "./pricing.ts";

type Stop = { id: number; zoneId: number; zoneName: string; routePosition: number | null };
export type RouteGroup<T> = { zoneId: number; name: string; orders: T[] };

/* Grupos por zona, já ordenados. A ordem das zonas não se guarda: é a da menor posição gravada em cada uma.
   Sem posição, um pedido fica no fim da sua zona e uma zona no fim, pela ordem de `zones` (a da Loja). */
export function routeGroups<T extends Stop>(orders: T[], zones: { id: number; name: string }[]): RouteGroup<T>[] {
  const position = (o: Stop) => o.routePosition ?? Infinity;
  const compare = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1); // Infinity - Infinity dá NaN
  const rank = (id: number) => zones.findIndex((z) => z.id === id) + 1 || Infinity;
  return [...Map.groupBy(orders, (o) => o.zoneId)]
    .map(([zoneId, list]) => ({
      zoneId, name: zones.find((z) => z.id === zoneId)?.name ?? list[0].zoneName,
      orders: list.sort((a, b) => compare(position(a), position(b)) || a.id - b.id),
    }))
    .sort((a, b) => compare(position(a.orders[0]), position(b.orders[0])) || compare(rank(a.zoneId), rank(b.zoneId)) || a.zoneId - b.zoneId);
}

export type SummaryItem = { kind: CategoryKind; categoryName: string; sizeName: string | null; quantity: number };
export const isMeal = (kind: CategoryKind) => kind === "semanal" || kind === "propria";

/* '10 marmitas + 2 outros' · '1 marmita' · '3 itens' */
export function itemsCount(items: Pick<SummaryItem, "kind" | "quantity">[]): string {
  const sum = (list: typeof items) => list.reduce((total, i) => total + i.quantity, 0);
  const meals = sum(items.filter((i) => isMeal(i.kind)));
  const others = sum(items) - meals;
  if (!meals) return `${others} ${others === 1 ? "item" : "itens"}`;
  return `${meals} ${meals === 1 ? "marmita" : "marmitas"}${others ? ` + ${others} ${others === 1 ? "outro" : "outros"}` : ""}`;
}

/* '5 marmitas M, 2 marmitas L, 1 poke, 2 sopas' */
export function itemsSummary(items: SummaryItem[]): string {
  const totals = new Map<string, { one: string; many: string; quantity: number }>();
  for (const { kind, categoryName, sizeName, quantity } of items) {
    const size = sizeName ? ` ${sizeName}` : "";
    const many = isMeal(kind) ? `marmitas${size}` : kind === "poke" ? "pokes" : categoryName.toLowerCase();
    // O nome das categorias é livre: só se passa ao singular uma palavra sozinha ('Sopas').
    const one = isMeal(kind) ? `marmita${size}` : kind === "poke" ? "poke" : many.replace(/^(\S+)s$/, "$1");
    const row = totals.get(many) ?? { one, many, quantity: 0 };
    totals.set(many, { ...row, quantity: row.quantity + quantity });
  }
  return [...totals.values()].map(({ one, many, quantity }) => `${quantity} ${quantity === 1 ? one : many}`).join(", ");
}

/* Só morada, zona e país: o nome e o telemóvel nunca seguem para o Google. */
export const mapUrl = (address: string, zoneName: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([address, zoneName, "Portugal"].join(", "))}`;
