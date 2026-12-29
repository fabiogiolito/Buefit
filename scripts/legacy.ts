/* Lê os ficheiros do site antigo (data/*.js, scripts soltos sem exports) para a importação e para os testes. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const root = join(import.meta.dirname, "..");
export const readLegacy = (file: string) => readFileSync(join(root, file), "utf8");
export const legacyExists = (file: string) => existsSync(join(root, file));

/* Corre os ficheiros juntos, como as tags <script> faziam, e devolve as constantes pedidas. */
export function evaluate<T>(sources: string[], names: string[]): T {
  return vm.runInNewContext(`${sources.join("\n")}\n;({ ${names.join(", ")} })`) as T;
}

export type LegacyWeek = { key: string; marmitas: string[]; sopas: [string, number][]; sumos: [string, number][] };

/* Os blocos de semanas.js pela ordem do ficheiro. A equipa repetiu chaves e um objeto JS só guarda a
   última de cada, por isso cada chave leva um prefixo único antes de o ficheiro ser avaliado. */
export function parseWeeks(source: string): LegacyWeek[] {
  let n = 0;
  const unique = source.replace(/(['"])(\d{4}-\d{1,2})\1(\s*:)/g, (_, quote, key, colon) => `${quote}${n++}|${key}${quote}${colon}`);
  const { WEEKS } = evaluate<{ WEEKS: Record<string, Omit<LegacyWeek, "key">> }>([unique], ["WEEKS"]);
  return Object.entries(WEEKS).map(([key, week]) => ({ key: key.split("|")[1], marmitas: week.marmitas, sopas: week.sopas ?? [], sumos: week.sumos ?? [] }));
}

type Tiers = Record<string, number>;
export type LegacyPrices = {
  semanal: Record<string, Tiers>; propria: Record<string, Tiers>;
  poke: Tiers; sobremesa: Tiers; sopa: Tiers; sumo: Tiers;
};

/* Os patamares, incluindo os que estão comentados ("// 5: 38,"), que vêm como desligados. */
export function parsePrices(source: string) {
  const live = evaluate<{ PRECOS: LegacyPrices }>([source], ["PRECOS"]).PRECOS;
  const all = evaluate<{ PRECOS: LegacyPrices }>([source.replace(/^(\s*)\/\/\s*(\d+\s*:\s*[\d.]+\s*,)/gm, "$1$2")], ["PRECOS"]).PRECOS;
  const tiers: { group: keyof LegacyPrices; size: string | null; quantity: number; price: number; active: boolean }[] = [];
  const add = (group: keyof LegacyPrices, size: string | null, every: Tiers, on: Tiers) => {
    for (const [quantity, price] of Object.entries(every)) tiers.push({ group, size, quantity: +quantity, price, active: quantity in on });
  };
  for (const group of ["semanal", "propria"] as const)
    for (const size of Object.keys(all[group])) add(group, size, all[group][size], live[group][size]);
  for (const group of ["poke", "sobremesa", "sopa", "sumo"] as const) add(group, null, all[group], live[group]);
  return tiers;
}
