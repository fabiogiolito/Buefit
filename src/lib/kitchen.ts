/* Soma o que há para produzir num dia de entrega. Os pedidos arquivados nunca contam. */
import { combinationKey, itemTitle, type OrderStatus } from "./orders.ts";
import type { CategoryKind } from "./pricing.ts";

export type KitchenOrder = {
  id: number;
  reference: string;
  status: OrderStatus;
  notes: string | null;
  internalNotes: string | null;
  items: {
    kind: CategoryKind; categoryId: number; categoryName: string; sizeName: string | null;
    name: string; description: string | null; quantity: number;
    components: { ingredientId: number | null; pokeOptionId: number | null; name: string; part: string }[];
  }[];
};

/* Uma linha de uma tabela: total e quantidade por tamanho. */
export type Row = { name: string; detail: string | null; total: number; bySize: Record<string, number> };

const table = () => {
  const rows = new Map<string, Row>();
  return {
    add(key: string, name: string, size: string | null, quantity: number, detail: string | null = null) {
      const row = rows.get(key) ?? { name, detail, total: 0, bySize: {} };
      row.total += quantity;
      if (size) row.bySize[size] = (row.bySize[size] ?? 0) + quantity;
      rows.set(key, row);
    },
    rows: () => [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, "pt")),
  };
};

export function kitchenTotals(orders: KitchenOrder[]) {
  const counted = orders.filter((o) => o.status !== "arquivado");
  const meals = table(), weekly = table(), custom = table(), ingredients = table(), pokes = table();
  const pokeParts = new Map<string, ReturnType<typeof table>>();
  const others = new Map<number, { name: string; rows: ReturnType<typeof table> }>();

  for (const { items } of counted) for (const item of items) {
    const { kind, name, sizeName: size, quantity, components } = item;
    if (kind === "semanal") {
      meals.add("", "Marmitas", size, quantity);
      weekly.add(name, name, size, quantity); // pelo nome: o mesmo prato pode vir de duas semanas
    } else if (kind === "propria") {
      meals.add("", "Marmitas", size, quantity);
      custom.add(components.length ? combinationKey(components) : itemTitle(item), itemTitle(item), size, quantity);
      // Pelo nome, para uma dose contar igual esteja ou não ligada ao catálogo. Repetido conta duas vezes.
      for (const c of components) ingredients.add(c.name, c.name, size, quantity);
    } else if (kind === "poke") {
      pokes.add(components.length ? combinationKey(components) : `${name}/${item.description}`, name, null, quantity, item.description);
      for (const c of components) {
        if (!pokeParts.has(c.part)) pokeParts.set(c.part, table());
        pokeParts.get(c.part)!.add(c.name, c.name, null, quantity);
      }
    } else {
      const category = others.get(item.categoryId) ?? { name: item.categoryName, rows: table() };
      others.set(item.categoryId, category);
      category.rows.add(name, name, null, quantity);
    }
  }

  const sum = (rows: Row[]) => rows.reduce((total, row) => total + row.total, 0);
  const pokeRows = pokes.rows();
  const otherRows = [...others.values()].map(({ name, rows }) => ({ name, rows: rows.rows() }));
  return {
    orders: counted.length,
    meals: meals.rows()[0] ?? null,
    pokeCount: sum(pokeRows),
    weekly: weekly.rows(),
    custom: custom.rows(),
    ingredients: ingredients.rows(),
    pokes: pokeRows,
    pokeParts: [...pokeParts].map(([name, rows]) => ({ name, rows: rows.rows() })),
    others: otherRows.map((c) => ({ ...c, total: sum(c.rows) })),
    notes: counted.filter((o) => o.notes || o.internalNotes).map(({ id, reference, notes, internalNotes }) => ({ id, reference, notes, internalNotes })),
  };
}
export type KitchenTotals = ReturnType<typeof kitchenTotals>;
