/* Lê os códigos de pedido do site antigo (/pedido.html?c=BF-…). É uma fotografia congelada: usa só os
   ficheiros data/*.js, nunca a base de dados, e porta javascript/funcoes.js sem o "melhorar" (contas em
   euros com decimais incluídas), para cada link mostrar exatamente o que mostrava.
   Só servidor: lê ficheiros do disco (ver outputFileTracingIncludes em next.config.ts). */
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Named = [name: string, extra: number, color?: string];
type Ingredient = [code: string, name: string, extra: number, ...rest: string[]];
type Tiers = Record<number, number>;
type Week = { marmitas: string[]; sopas: Named[]; sumos: Named[] };
type Kind = "semanal" | "propria" | "poke" | "sobremesa" | "sopa" | "sumo";
type Size = "M" | "L";

export type LegacyData = {
  WEEKS: Record<string, Week>;
  BASES: Ingredient[]; SIDES: Ingredient[]; PROTS: Ingredient[];
  POKE_TYPES: Named[]; POKE_BASES: Named[]; POKE_INGS: Named[];
  DESSERTS: Named[];
  ZONES: [name: string, fee: number][];
  PRECOS: Record<"semanal" | "propria", Record<Size, Tiers>> & Record<"poke" | "sobremesa" | "sopa" | "sumo", Tiers>;
  POKE_INCLUDED_INGS: number; POKE_EXTRA_ING: number;
  GROUP_LABELS: Record<Kind, string>;
};

/* Preços em euros, não em cêntimos. O preço unitário inclui os extras. */
export type LegacyItem = { qty: number; kind: Kind; tag: string; title: string; desc: string; price: number; extra: number };
export type LegacyOrder = { items: LegacyItem[]; zone: [name: string, fee: number] | null; weekKey: string; checksumOk: boolean; errors: string[] };

const FILES = ["ingredientes", "semanas", "pokes", "sobremesas", "zonas", "precos"];
const NAMES = ["WEEKS", "BASES", "SIDES", "PROTS", "POKE_TYPES", "POKE_BASES", "POKE_INGS", "DESSERTS", "ZONES", "PRECOS",
  "POKE_INCLUDED_INGS", "POKE_EXTRA_ING", "GROUP_LABELS"];
const sources = Object.fromEntries(FILES.map((file) => [file, readFileSync(join(process.cwd(), "data", `${file}.js`), "utf8")]));

/* Código do próprio repositório, avaliado ao carregar o módulo: um erro em semanas.js falha nos testes e no
   build. Nunca passar aqui nada que venha de um pedido. */
export const DADOS_ANTIGOS = new Function(`${Object.values(sources).join("\n")}\nreturn { ${NAMES.join(", ")} };`)() as LegacyData;

/* Chaves escritas mais do que uma vez em semanas.js: vale o último bloco, que pode não ser o que o cliente viu. */
const seen = new Set<string>();
const repeated = new Set<string>();
for (const [, key] of sources.semanas.matchAll(/^[ \t]*['"](\d{4}-\d{2})['"]\s*:/gm)) (seen.has(key) ? repeated : seen).add(key);
export const semanaRepetida = (weekKey: string) => repeated.has(weekKey);

/* Limites que o site antigo não tinha: um link forjado não pode prender o servidor em tierPrice. */
const MAX_LENGTH = 2000;
const MAX_QUANTITY = 999;

function codeChecksum(body: string) {
  let s = 0;
  for (let i = 0; i < body.length; i++) s = (s * 7 + body.charCodeAt(i)) % 36;
  return "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[s];
}

const findByCode = (list: Ingredient[], code: string) => list.find((it) => it[0] === code) ?? null;

function pokePriceFor(type: Named, base: Named, ings: Named[], data: LegacyData) {
  const extras = type[1] + base[1] + ings.reduce((s, g) => s + g[1], 0);
  return data.PRECOS.poke[1] + extras + Math.max(0, ings.length - data.POKE_INCLUDED_INGS) * data.POKE_EXTRA_ING;
}

function packTableFor(kind: Kind, size: Size | null, data: LegacyData): Tiers | null {
  if (kind === "semanal" || kind === "propria") return (size && data.PRECOS[kind][size]) || null;
  return kind === "poke" ? null : data.PRECOS[kind];
}

/* Maior pacote primeiro, resto a preço unitário. */
function tierPrice(count: number, table: Tiers) {
  const sizes = Object.keys(table).map(Number).sort((a, b) => b - a);
  let rest = count, total = 0;
  const packs: number[] = [];
  for (const s of sizes) while (rest >= s) {
    total += table[s];
    if (s > 1) packs.push(s);
    rest -= s;
  }
  return { total, packs };
}

/* O pacote aplica-se só ao valor base, os extras ficam de fora. Sem taxa de entrega. */
export function orderTotals(items: LegacyItem[], data: LegacyData = DADOS_ANTIGOS) {
  let subtotal = 0;
  const groups: Record<string, { kind: Kind; size: Size | null; table: Tiers; count: number }> = {};
  for (const o of items) {
    subtotal += o.price * o.qty;
    const size = o.tag === "M" || o.tag === "L" ? o.tag : null;
    const table = packTableFor(o.kind, size, data);
    if (!table) continue;
    (groups[o.kind + (size ? `:${size}` : "")] ||= { kind: o.kind, size, table, count: 0 }).count += o.qty;
  }
  let discount = 0;
  const packs: { kind: Kind; size: Size | null; label: string; packs: number[]; count: number; saving: number }[] = [];
  for (const g of Object.values(groups)) {
    const { total, packs: sizes } = tierPrice(g.count, g.table);
    const saving = g.table[1] * g.count - total;
    if (saving > 0.001) {
      discount += saving;
      packs.push({ kind: g.kind, size: g.size, label: data.GROUP_LABELS[g.kind] + (g.size ? ` ${g.size}` : ""), packs: sizes, count: g.count, saving });
    }
  }
  return { subtotal, discount, total: subtotal - discount, packs };
}

function pokeItemFor(qty: number, type: Named, base: Named, ings: Named[], data: LegacyData): LegacyItem {
  return {
    qty, kind: "poke", tag: "POKE", title: `Poke de ${type[0]}`,
    desc: `Base: ${base[0]}${ings.length ? ` · ${ings.map((g) => g[0]).join(", ")}` : ""}`,
    price: pokePriceFor(type, base, ings, data), extra: 0,
  };
}

/* O formato do código está descrito em javascript/funcoes.js. Só se pode mostrar o pedido se houver itens,
   `checksumOk` for true e `errors` estiver vazio. */
export function decodeOrderCode(input: string | null | undefined, data: LegacyData = DADOS_ANTIGOS): LegacyOrder {
  const { WEEKS, PRECOS, POKE_TYPES, POKE_BASES, POKE_INGS, DESSERTS, ZONES } = data;
  let weekKey = Object.keys(WEEKS).sort().pop()!; // sem segmento W vale a semana mais recente
  const invalid = (error: string): LegacyOrder => ({ items: [], zone: null, weekKey, checksumOk: false, errors: [error] });

  const raw = String(input || "");
  if (raw.length > MAX_LENGTH) return invalid("Código demasiado longo.");
  const clean = raw.toUpperCase().replace(/\s+/g, "").replace(/[–—]/g, "-").replace(/^BF-?/, "");
  const segs = clean.split("-").filter(Boolean);
  if (segs.length < 2) return invalid("Código demasiado curto ou vazio.");
  const check = segs.pop();
  const checksumOk = check === codeChecksum(segs.join("-"));
  const items: LegacyItem[] = [], errors: string[] = [];
  let zone: LegacyOrder["zone"] = null;

  const wSeg = segs.find((s) => /^W\d{4}$/.test(s));
  if (wSeg) {
    const key = `20${wSeg.slice(1, 3)}-${wSeg.slice(3)}`;
    if (WEEKS[key]) weekKey = key;
    else errors.push(`Menu da semana ${key} não encontrado — adiciona-o em semanas.js.`);
  }
  const weekMenu = WEEKS[weekKey];

  for (const seg of segs) {
    const parts = seg.match(/^(\d*)([A-Z].*)$/);
    if (!parts) { errors.push(`Segmento inválido: “${seg}”`); continue; }
    const qty = parts[1] ? parseInt(parts[1], 10) : 1;
    if (qty > MAX_QUANTITY) { errors.push(`Quantidade inválida em “${seg}”`); continue; }
    const tok = parts[2];
    let m: RegExpMatchArray | null;

    if ((m = tok.match(/^([BAP]\d+)([BAP]\d+)([BAP]\d+)(M|L)$/))) {
      const lists: Record<string, Ingredient[]> = { B: data.BASES, A: data.SIDES, P: data.PROTS };
      const codes = [m[1], m[2], m[3]];
      const picks = codes.map((c) => findByCode(lists[c[0]], c)).filter((it) => it !== null);
      if (picks.length < 3) { errors.push(`Ingrediente desconhecido em “${seg}”`); continue; }
      const extra = picks.reduce((s, it) => s + it[2], 0);
      items.push({
        qty, kind: "propria", tag: m[4], title: `Marmita ${codes.join("+")}`,
        desc: picks.map((it) => it[1]).join(" + "),
        price: PRECOS.propria[m[4] as Size][1] + extra, extra,
      });
    } else if (tok === wSeg) {
      continue; // segmento da semana, já tratado acima
    } else if ((m = tok.match(/^S(\d+)(M|L)$/))) {
      const w = weekMenu.marmitas[+m[1] - 1];
      if (!w) { errors.push(`Marmita semanal nº${m[1]} não existe no menu da semana ${weekKey}`); continue; }
      items.push({ qty, kind: "semanal", tag: m[2], title: `Marmita ${m[1]} (semana ${weekKey})`, desc: w, price: PRECOS.semanal[m[2] as Size][1], extra: 0 });
    } else if ((m = tok.match(/^K(\d+)B(\d+)(?:I([\d.]+))?$/)) || (m = tok.match(/^K([SAFT])([AQ])(\d*)$/))) {
      /* K1B2I1.3.5, ou o formato mais antigo KSA135, com um algarismo por ingrediente e 0 = 10 */
      const old = /\D/.test(m[1]);
      const type = POKE_TYPES[old ? "SAFT".indexOf(m[1]) : +m[1] - 1];
      const base = POKE_BASES[old ? "AQ".indexOf(m[2]) : +m[2] - 1];
      const numbers = old ? [...m[3]].map((d) => (d === "0" ? 10 : +d)) : m[3] ? m[3].split(".").map(Number) : [];
      const ings = numbers.map((n) => POKE_INGS[n - 1]);
      if (!type || !base || ings.includes(undefined as never)) { errors.push(`Poke desconhecido em “${seg}”`); continue; }
      items.push(pokeItemFor(qty, type, base, ings, data));
    } else if ((m = tok.match(/^D(\d+)$/)) && DESSERTS[+m[1] - 1]) {
      const [name, extra] = DESSERTS[+m[1] - 1];
      items.push({ qty, kind: "sobremesa", tag: "DOCE", title: name, desc: "", price: PRECOS.sobremesa[1] + extra, extra });
    } else if ((m = tok.match(/^Z(\d+)$/)) && weekMenu.sopas[+m[1] - 1]) {
      const [name, extra] = weekMenu.sopas[+m[1] - 1];
      items.push({ qty, kind: "sopa", tag: "SOPA", title: name, desc: "", price: PRECOS.sopa[1] + extra, extra });
    } else if ((m = tok.match(/^U(\d+)$/)) && weekMenu.sumos[+m[1] - 1]) {
      const [name, extra] = weekMenu.sumos[+m[1] - 1];
      items.push({ qty, kind: "sumo", tag: "SUMO", title: name, desc: "", price: PRECOS.sumo[1] + extra, extra });
    } else if ((m = tok.match(/^E(\d+)$/)) && ZONES[+m[1] - 1]) {
      zone = ZONES[+m[1] - 1];
    } else {
      errors.push(`Segmento não reconhecido: “${seg}”`);
    }
  }
  return { items, zone, weekKey, checksumOk, errors };
}
