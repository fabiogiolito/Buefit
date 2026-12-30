/* Regras dos pedidos no admin: estados, construção dos itens a partir do catálogo e valores.
   Puro e sem base de dados; quem lê e grava é src/db/orders.ts. */
import type { Catalog } from "../db/catalog.ts";
import type { AppliedPack } from "../db/schema.ts";
import type { DeliveryDay } from "./delivery.ts";
import { orderTotals, pokePrice, unitPrice, type CategoryKind, type PriceGroup } from "./pricing.ts";

/* ---------- Estados ---------- */

export const orderStatuses = ["criado", "recebido", "aprovado", "em_preparacao", "entregue", "arquivado"] as const;
export type OrderStatus = (typeof orderStatuses)[number];
export const paymentStatuses = ["por_combinar", "a_cobrar", "pago"] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

export const statusLabels: Record<OrderStatus, string> = {
  criado: "Criado", recebido: "Recebido", aprovado: "Aprovado", em_preparacao: "Em preparação", entregue: "Entregue", arquivado: "Arquivado",
};
export const paymentLabels: Record<PaymentStatus, string> = { por_combinar: "Por combinar", a_cobrar: "A cobrar na entrega", pago: "Pago" };

/* O passo seguinte de cada estado, que é o botão principal do pedido. */
export const nextStep: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  criado: { to: "recebido", label: "Marcar recebido" },
  recebido: { to: "aprovado", label: "Aprovar" },
  aprovado: { to: "em_preparacao", label: "Em preparação" },
  em_preparacao: { to: "entregue", label: "Entregue" },
};

/* ---------- Itens ---------- */

/* O que o browser envia de um item novo: só referências ao catálogo, nunca nomes nem preços. */
export type ItemRef =
  | { kind: "semanal"; menuItemId: number; sizeId: number }
  | { kind: "propria"; sizeId: number; ingredientIds: number[] }
  | { kind: "poke"; typeId: number; baseId: number; ingredientIds: number[] }
  | { kind: "simples"; menuItemId: number }
  | { kind: "simples"; productId: number };

export type ItemComponent = { ingredientId: number | null; pokeOptionId: number | null; role: string; name: string; extraCents: number };

/* Um item como fica gravado em order_items, com os seus componentes. */
export type ItemCopy = {
  kind: CategoryKind;
  categoryId: number; categoryName: string;
  sizeId: number | null; sizeName: string | null;
  menuItemId: number | null; productId: number | null;
  name: string; description: string | null;
  unitPriceCents: number; extraCents: number;
  components: ItemComponent[];
};

export type MenuItem = { id: number; categoryId: number; name: string; extraCents: number };
export type PokeRules = { includedIngredients: number; extraIngredientCents: number };

/* Copia um item do catálogo com o preço atual. null = a escolha é inválida ou já não está à venda. */
export function buildItem(ref: ItemRef, catalog: Catalog, menuItems: MenuItem[], pokeRules: PokeRules): ItemCopy | null {
  const menuItem = "menuItemId" in ref ? menuItems.find((i) => i.id === ref.menuItemId) : undefined;
  const product = "productId" in ref ? catalog.categories.flatMap((c) => c.products).find((p) => p.id === ref.productId) : undefined;
  const source = menuItem ?? product;
  const category = catalog.categories.find((c) => c.kind === ref.kind && (source ? c.id === source.categoryId : c.kind !== "simples" && c.kind !== "semanal"));
  if (!category) return null;

  const sizeId = "sizeId" in ref ? ref.sizeId : null;
  const group = catalog.priceGroups.find((g) => g.categoryId === category.id && g.sizeId === sizeId);
  const base = group && unitPrice(group.tiers);
  if (base === undefined || base === null) return null;
  const item = {
    kind: ref.kind, categoryId: category.id, categoryName: category.name,
    sizeId, sizeName: catalog.sizes.find((s) => s.id === sizeId)?.code ?? null,
    menuItemId: menuItem?.id ?? null, productId: product?.id ?? null, description: null, components: [],
  };

  if (ref.kind === "propria") {
    const components = ref.ingredientIds.map((id) => {
      const from = catalog.ingredientCategories.find((c) => c.ingredients.some((i) => i.id === id));
      const ingredient = from?.ingredients.find((i) => i.id === id);
      return from && ingredient && { ingredientId: id, pokeOptionId: null, role: from.name, name: ingredient.name, extraCents: ingredient.extraCents };
    });
    // Um compartimento por categoria de ingredientes, cada um com um ingrediente de qualquer categoria.
    if (components.length !== catalog.ingredientCategories.length || !components.every((c) => c !== undefined)) return null;
    const extraCents = components.reduce((sum, c) => sum + c.extraCents, 0);
    return { ...item, name: "Marmita personalizada", description: components.map((c) => c.name).join(" + "), unitPriceCents: base + extraCents, extraCents, components };
  }

  if (ref.kind === "poke") {
    const type = catalog.poke.types.find((o) => o.id === ref.typeId);
    const pokeBase = catalog.poke.bases.find((o) => o.id === ref.baseId);
    const ids = new Set(ref.ingredientIds);
    const ingredients = catalog.poke.ingredients.filter((o) => ids.has(o.id));
    if (!type || !pokeBase || !ingredients.length || ingredients.length !== ref.ingredientIds.length) return null;
    const unitPriceCents = pokePrice(base, { type, base: pokeBase, ingredients }, pokeRules);
    const component = (role: string) => (o: typeof type) => ({ ingredientId: null, pokeOptionId: o.id, role, name: o.name, extraCents: o.extraCents });
    return {
      ...item, name: `Poke de ${type.name}`, description: `Base: ${pokeBase.name} · ${ingredients.map((o) => o.name).join(", ")}`,
      unitPriceCents, extraCents: unitPriceCents - base,
      components: [component("Proteína")(type), component("Base")(pokeBase), ...ingredients.map(component("Ingrediente"))],
    };
  }

  if (!source) return null;
  return { ...item, name: source.name, unitPriceCents: base + source.extraCents, extraCents: source.extraCents };
}

const componentKey = (c: { ingredientId: number | null; pokeOptionId: number | null; name: string }) =>
  c.ingredientId ? `i${c.ingredientId}` : c.pokeOptionId ? `p${c.pokeOptionId}` : c.name;

/* Igual para combinações com os mesmos componentes, por qualquer ordem. */
export const combinationKey = (components: Parameters<typeof componentKey>[0][]) => components.map(componentKey).sort().join("|");

/* Dois itens com a mesma chave são o mesmo produto ao mesmo preço, e juntam-se numa linha. */
const itemKey = (i: ItemCopy) =>
  [i.kind, i.categoryId, i.sizeId, i.menuItemId, i.productId, i.name, i.unitPriceCents, combinationKey(i.components)].join("/");

/* `ref` e `legacy` dizem de onde vem um item novo: do catálogo, ou da posição no código de um pedido antigo. */
export type OrderLine = ItemCopy & { id: number | null; ref?: ItemRef; legacy?: number; quantity: number };

export const MAX_QUANTITY = 999;

/* Os itens novos iguais a outro já no pedido, com o mesmo preço, somam à quantidade. */
export function mergeLines(lines: OrderLine[]): OrderLine[] {
  const merged: OrderLine[] = [];
  for (const line of lines) {
    const same = line.id === null && merged.find((m) => itemKey(m) === itemKey(line));
    if (same) same.quantity += line.quantity;
    else merged.push({ ...line });
  }
  return merged;
}

/* 'Frango com arroz', ou a combinação nas personalizadas, que se chamam todas da mesma maneira. */
export const itemTitle = (i: { kind: CategoryKind; name: string; description: string | null }) => (i.kind === "propria" && i.description) || i.name;

/* ---------- Valores ---------- */

export type OrderAmounts = {
  subtotalCents: number; packDiscountCents: number; manualDiscountCents: number; feeCents: number; totalCents: number; packs: AppliedPack[];
};

/* A única conta do admin: serve a pré-visualização, a edição e a criação.
   `saved` é o pedido como está gravado: com os mesmos itens e quantidades, o desconto de pacotes não se
   recalcula, para corrigir uma morada nunca mudar o valor de um pedido antigo.
   O desconto manual vem tal como foi escrito; quem grava recusa-o se passar de maxManualCents. */
export function orderAmounts(input: {
  lines: { id: number | null; categoryId: number; sizeId: number | null; quantity: number; unitPriceCents: number }[];
  groups: PriceGroup[];
  feeCents: number;
  manualDiscountCents: number;
  saved?: { lines: { id: number | null; quantity: number }[]; packDiscountCents: number; packs: AppliedPack[] } | null;
}): OrderAmounts & { maxManualCents: number } {
  const { lines, groups, feeCents, manualDiscountCents, saved } = input;
  const totals = orderTotals(lines, groups);
  const { subtotalCents } = totals;
  const untouched = saved && lines.length === saved.lines.length
    && lines.every((line) => line.id !== null && saved.lines.some((s) => s.id === line.id && s.quantity === line.quantity));
  // Itens com preço antigo e tabelas novas: o desconto nunca pode passar do subtotal.
  const packDiscountCents = untouched ? saved.packDiscountCents : Math.min(totals.discountCents, subtotalCents);
  const packs = untouched ? saved.packs : totals.packs.map(({ label, packs, quantity, savingCents }) => ({ label, packs, quantity, savingCents }));
  const maxManualCents = subtotalCents - packDiscountCents;
  const applied = Math.min(Math.max(0, manualDiscountCents), maxManualCents);
  return {
    subtotalCents, packDiscountCents, packs, feeCents, maxManualCents, manualDiscountCents: applied,
    totalCents: maxManualCents - applied + feeCents,
  };
}

/* ---------- Entrega ---------- */

/* Aviso ao escolher o dia; a equipa pode gravar na mesma. `savedDate` é o dia que o pedido já ocupa
   (null se for novo ou arquivado): o próprio pedido não conta, nem se avisa da antecedência. */
export function dayWarning(date: string, days: DeliveryDay[], savedDate: string | null): string | null {
  if (!days.length) return null;
  const own = date === savedDate;
  if (date < days[0].date) return own ? null : "Este dia já passou.";
  const day = days.find((d) => d.date === date);
  if (!day) return own ? null : "Este dia ainda não está aberto na loja.";
  const booked = day.booked - (own ? 1 : 0);
  if (day.capacity === 0) return "Não há entregas neste dia.";
  if (booked >= day.capacity) return `Dia cheio: já tem ${booked} de ${day.capacity} ${day.capacity === 1 ? "pedido" : "pedidos"}.`;
  return day.reason === "antecedencia" && !own ? "Este dia já não cumpre a antecedência da loja." : null;
}

/* 'há 3 horas', 'há 12 dias' */
export function timeAgo(from: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - from.getTime()) / 6e4));
  const format = new Intl.RelativeTimeFormat("pt-PT", { numeric: "always" });
  if (minutes < 1) return "agora mesmo";
  if (minutes < 60) return format.format(-minutes, "minute");
  if (minutes < 60 * 24) return format.format(-Math.floor(minutes / 60), "hour");
  return format.format(-Math.floor(minutes / 60 / 24), "day");
}
