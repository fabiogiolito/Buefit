/* Importa os dados de data/*.js. Pode correr as vezes que for preciso: cada item entra uma única vez
   (registo em legacy_imports), por isso só acrescenta o que é novo e nunca repõe o que foi editado,
   arquivado ou apagado no admin. */
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, type Tx } from "../src/db/index.ts";
import * as t from "../src/db/schema.ts";
import { defaultSettings } from "../src/db/settings.ts";
import { addDays, addWeeks, lisbonInstant } from "../src/lib/dates.ts";
import { menuLabel, weekPeriod } from "../src/lib/menu.ts";
import { evaluate, parsePrices, parseWeeks, readLegacy } from "./legacy.ts";

type Named = [name: string, extra: number, color?: string];
type LegacyIngredient = [code: string, name: string, extra: number, icon: string, group: string, violates: string];

const cents = (euros: number) => Math.round(euros * 100);
const clean = (text: string) => text.trim().replace(/\s+/g, " ");
const data = (file: string, ...names: string[]) => evaluate<Record<string, never>>([readLegacy(`data/${file}.js`)], names);

const ingredientes = data("ingredientes", "DIETAS", "BASES", "SIDES", "PROTS") as unknown as
  { DIETAS: [string, string, string][]; BASES: LegacyIngredient[]; SIDES: LegacyIngredient[]; PROTS: LegacyIngredient[] };
const pokes = data("pokes", "POKE_TYPES", "POKE_BASES", "POKE_INGS") as unknown as Record<"POKE_TYPES" | "POKE_BASES" | "POKE_INGS", Named[]>;
const { DESSERTS } = data("sobremesas", "DESSERTS") as unknown as { DESSERTS: Named[] };
const { ZONES } = data("zonas", "ZONES") as unknown as { ZONES: Named[] };
const { GALERIA } = data("galeria", "GALERIA") as unknown as { GALERIA: [file: string, alt: string, link?: string][] };
const { WHATSAPP_NUMERO } = data("mensagens", "WHATSAPP_NUMERO") as unknown as { WHATSAPP_NUMERO: string };
const precos = data("precos", "POKE_INCLUDED_INGS", "POKE_EXTRA_ING", "GROUP_LABELS") as unknown as
  { POKE_INCLUDED_INGS: number; POKE_EXTRA_ING: number; GROUP_LABELS: Record<string, string> };

/* O 1.º bloco de semanas.js é a semana 33 de 2026 e há um por semana: a posição diz a semana
   verdadeira, a chave escrita não (a equipa esqueceu-se de a mudar várias vezes). */
const FIRST_WEEK = { year: 2026, week: 33 };
const weeks = parseWeeks(readLegacy("data/semanas.js"));
if (weeks[0]?.key !== "2026-33") throw new Error("O primeiro bloco de data/semanas.js devia ser 2026-33: a ordem do ficheiro mudou.");

let added = 0;
async function once(tx: Tx, key: string, insert: () => Promise<unknown>) {
  const isNew = await tx.insert(t.legacyImports).values({ key }).onConflictDoNothing().returning();
  if (!isNew.length) return;
  await insert();
  added++;
}

await db.transaction(async (tx) => {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('buefit:seed'))`); // duas importações ao mesmo tempo esperam uma pela outra

  for (const [i, [key, name, category]] of ingredientes.DIETAS.entries())
    await once(tx, `dieta:${key}`, () => tx.insert(t.diets).values({ key, name, type: category === "Alergéneos" ? "alergeneo" : "dieta", position: i }));

  for (const [i, [code, weightGrams]] of ([["M", 300], ["L", 400]] as const).entries())
    await once(tx, `tamanho:${code}`, () => tx.insert(t.mealSizes).values({ code, weightGrams, position: i }));

  const categories = [
    { legacy: "semanal", slug: "menu-da-semana", kind: "semanal", weekly: true },
    { legacy: "propria", slug: "monta-a-tua", kind: "propria", weekly: false },
    { legacy: "poke", slug: "pokes", kind: "poke", weekly: false },
    { legacy: "sobremesa", slug: "sobremesas", kind: "simples", weekly: false },
    { legacy: "sopa", slug: "sopas", kind: "simples", weekly: true },
    { legacy: "sumo", slug: "sumos", kind: "simples", weekly: true },
  ] as const;
  for (const [i, { legacy, ...category }] of categories.entries())
    await once(tx, `categoria:${legacy}`, () => tx.insert(t.categories).values({ ...category, name: precos.GROUP_LABELS[legacy], position: i }));

  /* Dietas criadas no admin: os ingredientes importados depois ficam por rever para elas. */
  const known = new Set(ingredientes.DIETAS.map(([key]) => key));
  const unreviewed = (await tx.select().from(t.diets)).map((d) => d.key).filter((key) => !known.has(key));

  /* Os ids leem-se da base de dados; o que a equipa entretanto apagou fica de fora. */
  const bySlug = new Map((await tx.select().from(t.categories)).map((c) => [c.slug, c.id]));
  const categoryId = (legacy: string) => bySlug.get(categories.find((c) => c.legacy === legacy)!.slug);
  const sizeId = new Map((await tx.select().from(t.mealSizes)).map((s) => [s.code, s.id]));

  for (const tier of parsePrices(readLegacy("data/precos.js"))) {
    const category = categoryId(tier.group);
    const size = tier.size ? sizeId.get(tier.size) : null;
    if (!category || size === undefined) continue;
    await once(tx, `preco:${tier.group}:${tier.size ?? ""}:${tier.quantity}`, () =>
      tx.insert(t.priceTiers).values({ categoryId: category, sizeId: size, quantity: tier.quantity, priceCents: cents(tier.price), active: tier.active }).onConflictDoNothing());
  }

  const lists = [["B", "Base", ingredientes.BASES], ["A", "Acompanhamento", ingredientes.SIDES], ["P", "Proteína", ingredientes.PROTS]] as const;
  for (const [i, [code, name, list]] of lists.entries()) {
    await once(tx, `ingredientes:${code}`, () => tx.insert(t.ingredientCategories).values({ code, name, position: i }));
    const [category] = await tx.select().from(t.ingredientCategories).where(eq(t.ingredientCategories.code, code));
    if (!category) continue;
    const groups = [...new Set(list.map((item) => item[4]).filter(Boolean))];
    for (const [j, group] of groups.entries())
      await once(tx, `grupo:${code}:${group}`, () => tx.insert(t.ingredientGroups).values({ categoryId: category.id, name: group, position: j }).onConflictDoNothing());
    const groupIds = new Map((await tx.select().from(t.ingredientGroups).where(eq(t.ingredientGroups.categoryId, category.id))).map((g) => [g.name, g.id]));
    for (const [j, [legacyCode, itemName, extra, icon, group, violates]] of list.entries())
      await once(tx, `ingrediente:${legacyCode}`, async () => {
        const inserted = await tx.insert(t.ingredients).values({
          categoryId: category.id, groupId: groupIds.get(group), legacyCode, name: clean(itemName), extraCents: cents(extra), icon,
          violates: violates.split(/[\s,]+/).filter(Boolean), unreviewed, position: j,
        }).onConflictDoNothing().returning();
        if (!inserted.length) console.warn(`${legacyCode} ${itemName}: o código já foi usado no admin, não foi importado.`);
      });
  }

  /* Pokes, sobremesas e menus antigos não têm informação de dietas: `violates` fica null (por classificar). */
  for (const [kind, prefix, list] of [["tipo", "K", pokes.POKE_TYPES], ["base", "B", pokes.POKE_BASES], ["ingrediente", "I", pokes.POKE_INGS]] as const)
    for (const [i, [name, extra, color]] of list.entries())
      await once(tx, `poke:${prefix}${i + 1}`, () => tx.insert(t.pokeOptions).values({ kind, legacyCode: `${prefix}${i + 1}`, name: clean(name), extraCents: cents(extra), color, position: i }));

  const desserts = categoryId("sobremesa");
  if (desserts) for (const [i, [name, extra]] of DESSERTS.entries())
    await once(tx, `sobremesa:D${i + 1}`, () => tx.insert(t.products).values({ categoryId: desserts, legacyCode: `D${i + 1}`, name: clean(name), extraCents: cents(extra), position: i }));

  for (const [i, [name, fee]] of ZONES.entries())
    await once(tx, `zona:E${i + 1}`, () => tx.insert(t.zones).values({ legacyCode: `E${i + 1}`, name: clean(name), feeCents: cents(fee), position: i }));

  for (const [i, block] of weeks.entries()) {
    const { year, week } = addWeeks(FIRST_WEEK.year, FIRST_WEEK.week, i);
    await once(tx, `semana:${year}-${week}`, async () => {
      const period = weekPeriod({ year, week }); // aceita encomendas desde a quinta-feira anterior, às 18:00
      const [other] = await tx.select().from(t.weeklyMenus)
        .where(and(eq(t.weeklyMenus.status, "publicado"), lte(t.weeklyMenus.startsOn, period.endsOn), gte(t.weeklyMenus.endsOn, period.startsOn))).limit(1);
      const [menu] = await tx.insert(t.weeklyMenus)
        .values({ year, week, ...period, legacyKey: block.key, ordersFrom: lisbonInstant(addDays(period.startsOn, -4), "18:00"), ...(other ? { status: "rascunho" } : { status: "publicado", publishedAt: new Date(period.startsOn) }) })
        .onConflictDoNothing().returning();
      if (!menu) return console.warn(`Semana ${year}-${week}: já existe um menu feito no admin, não foi importada.`);
      if (other) console.warn(`Semana ${year}-${week}: tem dias em comum com o menu "${menuLabel(other)}", ficou em rascunho.`);
      const lines = [
        ["semanal", "S", block.marmitas.map((name) => [name, 0] as const)], ["sopa", "Z", block.sopas], ["sumo", "U", block.sumos],
      ] as const;
      const items = lines.flatMap(([legacy, prefix, list]) => list.map(([name, extra], j) => ({
        menuId: menu.id, categoryId: categoryId(legacy)!, legacyCode: `${prefix}${j + 1}`, name: clean(name), extraCents: cents(extra), position: j,
      })));
      if (items.length) await tx.insert(t.weeklyMenuItems).values(items);
    });
  }

  for (const [i, [file, alt, link]] of GALERIA.entries())
    await once(tx, `galeria:${file}`, () => tx.insert(t.galleryItems).values({
      url: `/images/galeria/${file}`, posterUrl: /\.(mp4|webm|mov)$/i.test(file) ? `/images/galeria/${file.replace(/\.\w+$/, ".poster.jpg")}` : null,
      alt, linkUrl: link, position: i,
    }));

  /* Isto não existia em data/*.js: vem dos textos do site ou são valores iniciais a confirmar pela equipa. */
  for (const [i, name] of ["MB Way", "Dinheiro", "Cartão", "Edenred / Alimentação"].entries())
    await once(tx, `pagamento:${name}`, () => tx.insert(t.paymentMethods).values({ name, position: i }).onConflictDoNothing());

  await once(tx, "entregas", () => tx.insert(t.deliveryRules).values(
    { weekdays: [1, 2, 3, 4, 5], dailyCapacity: 20, minDays: 1, cutoffTime: "18:00", horizonDays: 21 }).onConflictDoNothing());

  const initial = {
    ...defaultSettings,
    contacts: { ...defaultSettings.contacts, whatsapp: WHATSAPP_NUMERO },
    poke: { includedIngredients: precos.POKE_INCLUDED_INGS, extraIngredientCents: cents(precos.POKE_EXTRA_ING) },
  };
  for (const [key, value] of Object.entries(initial))
    await once(tx, `definicoes:${key}`, () => tx.insert(t.settings).values({ key, value }).onConflictDoNothing());
  /* O modelo inicial passou a dizer {quando}. Só muda se ainda for, letra por letra, o texto inicial antigo. */
  await once(tx, "definicoes:lembrete-quando", () => tx.update(t.settings)
    .set({ value: sql`jsonb_set(${t.settings.value}, '{reminder}', to_jsonb(${defaultSettings.messages.reminder}::text))` })
    .where(sql`${t.settings.key} = 'messages' and ${t.settings.value} ->> 'reminder' = 'Olá {nome}! A tua encomenda Bué FIT! {numero} chega {data}.'`));
});

console.log(`Importação concluída: ${added} itens novos, ${weeks.length} semanas no ficheiro.`);
await db.$client.end();
