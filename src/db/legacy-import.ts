/* Traz para um pedido novo os itens de um link ou código do site antigo, com os preços antigos.
   Só o código vem do browser: ao gravar volta a ser descodificado aqui. */
import { eq, inArray } from "drizzle-orm";
import { DADOS_ANTIGOS as OLD, decodeOrderCode, orderTotals, semanaRepetida, type LegacyItem } from "../lib/legacy-orders.ts";
import type { LineComponent, ResolvedItem } from "../lib/cart.ts";
import type { Db, Tx } from "./index.ts";
import * as t from "./schema.ts";

const cents = (euros: number) => Math.round(euros * 100);
const clean = (text: string) => text.trim().replace(/\s+/g, " "); // como scripts/seed.ts grava os nomes

/* Aceita o link inteiro, com o que estiver à volta na mensagem, ou só o código. */
export function codeFrom(input: string): string {
  const link = input.match(/[?&]c=([^&#\s]+)/);
  if (!link) return input.match(/\bBF[-–—][\w.–—-]*\w/i)?.[0] ?? input.trim();
  try {
    return decodeURIComponent(link[1]);
  } catch {
    return link[1];
  }
}

export type LegacyImport = {
  code: string;
  lines: { index: number; quantity: number; item: ResolvedItem }[];
  zoneId: number | null;
  feeCents: number | null;
  originalTotalCents: number;
  problems: string[]; // o que não se percebeu; o resto importa-se na mesma
  repeatedWeek: string | null; // semana com chave repetida: os pratos podem não ser os que o cliente viu
};

export async function importLegacy(db: Db | Tx, input: string): Promise<LegacyImport> {
  const code = codeFrom(input);
  const { items, zone, weekKey, checksumOk, errors } = decodeOrderCode(code);
  const problems = [...errors];
  if (items.length && !checksumOk) problems.unshift("O carácter de verificação não bate certo: o código pode estar incompleto ou ter um erro.");

  const repeated = semanaRepetida(weekKey);
  const categories = await db.select().from(t.categories);
  const sizes = await db.select().from(t.mealSizes);
  const ingredients = await db.select().from(t.ingredients);
  const pokeOptions = await db.select().from(t.pokeOptions);
  const products = await db.select().from(t.products);
  // Só há correspondência segura se a chave disser respeito a um único menu.
  const menus = repeated ? [] : await db.select({ id: t.weeklyMenus.id }).from(t.weeklyMenus).where(eq(t.weeklyMenus.legacyKey, weekKey));
  const menuItems = menus.length === 1 ? await db.select().from(t.weeklyMenuItems).where(inArray(t.weeklyMenuItems.menuId, menus.map((m) => m.id))) : [];

  const slugs: Partial<Record<LegacyItem["kind"], string>> = { sobremesa: "sobremesas", sopa: "sopas", sumo: "sumos" };
  function copy(old: LegacyItem): ResolvedItem | null {
    const kind = old.kind === "semanal" || old.kind === "propria" || old.kind === "poke" ? old.kind : "simples";
    const category = categories.find((c) => c.kind === kind && (kind !== "simples" || c.slug === slugs[old.kind]));
    if (!category) return null;
    const size = old.tag === "M" || old.tag === "L" ? old.tag : null;
    const unitPriceCents = cents(old.price);
    const item: ResolvedItem = {
      kind, categoryId: category.id, categoryName: category.name, sizeId: sizes.find((s) => s.code === size)?.id ?? null, sizeName: size,
      menuItemId: null, productId: null, name: clean(kind === "semanal" ? old.desc : old.title), description: null,
      unitPriceCents, extraCents: cents(old.extra), customerDiscountCents: 0, components: [],
    };
    if (kind === "propria") {
      // O título traz os códigos: 'Marmita B1+A2+P3'. É por eles que a cozinha conta os ingredientes.
      const components = old.title.replace("Marmita ", "").split("+").map((legacyCode): LineComponent => {
        const [, name, extra] = [...OLD.BASES, ...OLD.SIDES, ...OLD.PROTS].find((i) => i[0] === legacyCode)!;
        const current = ingredients.find((i) => i.legacyCode === legacyCode);
        const role = { B: "Base", A: "Acompanhamento", P: "Proteína" }[legacyCode[0]]!;
        return { ingredientId: current?.id ?? null, pokeOptionId: null, role, name: clean(name), extraCents: cents(extra) };
      });
      return { ...item, name: "Marmita personalizada", description: components.map((c) => c.name).join(" + "), components };
    }
    if (kind === "poke") {
      const [base, toppings = ""] = old.desc.replace("Base: ", "").split(" · ");
      const component = (list: typeof OLD.POKE_TYPES, prefix: string, option: "tipo" | "base" | "ingrediente", role: string) => (name: string): LineComponent => {
        const i = list.findIndex((o) => o[0] === name);
        const current = pokeOptions.find((o) => o.kind === option && o.legacyCode === `${prefix}${i + 1}`);
        return { ingredientId: null, pokeOptionId: current?.id ?? null, role, name: clean(name), extraCents: cents(list[i]?.[1] ?? 0) };
      };
      return {
        ...item, description: clean(old.desc), extraCents: unitPriceCents - cents(OLD.PRECOS.poke[1]),
        components: [
          component(OLD.POKE_TYPES, "K", "tipo", "Tipo")(old.title.replace("Poke de ", "")),
          component(OLD.POKE_BASES, "B", "base", "Base")(base),
          ...toppings.split(", ").filter(Boolean).map(component(OLD.POKE_INGS, "I", "ingrediente", "Ingrediente")),
        ],
      };
    }
    if (old.kind === "sobremesa") {
      const code = `D${OLD.DESSERTS.findIndex((d) => d[0] === old.title) + 1}`;
      return { ...item, productId: products.find((p) => p.legacyCode === code)?.id ?? null };
    }
    const same = menuItems.filter((i) => i.categoryId === category.id && i.name === item.name);
    return { ...item, menuItemId: same.length === 1 ? same[0].id : null };
  }

  const lines = items.flatMap((old, index) => {
    const item = old.qty > 0 ? copy(old) : null;
    if (!item) problems.push(`Não foi possível importar “${old.title}”.`);
    return item ? [{ index, quantity: old.qty, item }] : [];
  });

  const zoneCode = zone && `E${OLD.ZONES.findIndex(([name]) => name === zone[0]) + 1}`;
  const [found] = zoneCode ? await db.select().from(t.zones).where(eq(t.zones.legacyCode, zoneCode)) : [];
  if (zone && !found?.active) problems.push(`A zona “${zone[0]}” já não existe. Escolhe outra.`);

  return {
    code, lines, problems,
    zoneId: found?.active ? found.id : null,
    feeCents: found?.active ? cents(zone![1]) : null,
    originalTotalCents: cents(orderTotals(items).total + (zone?.[1] ?? 0)),
    repeatedWeek: repeated && items.some((i) => ["semanal", "sopa", "sumo"].includes(i.kind)) ? weekKey : null,
  };
}
