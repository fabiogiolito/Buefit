import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { DADOS_ANTIGOS, decodeOrderCode, orderTotals, semanaRepetida, type LegacyData, type LegacyItem, type LegacyOrder } from "./legacy-orders.ts";

/* Compara com o javascript/funcoes.js original. Só deixa de correr se esse ficheiro for apagado. */
const ORIGINAL = "javascript/funcoes.js";
const options = { skip: !existsSync(ORIGINAL) };
type Original = {
  encodeOrderCode(order: { key: string; qty: number }[], zone: string | null): string | null;
  decodeOrderCode(code: string): LegacyOrder;
  orderTotals(items: LegacyItem[]): ReturnType<typeof orderTotals>;
  codeChecksum(body: string): string;
};
function original(data: LegacyData): Original {
  const all = { ...data, DIETAS: [] };
  return new Function(...Object.keys(all), `${readFileSync(ORIGINAL, "utf8")}\nreturn { encodeOrderCode, decodeOrderCode, orderTotals, codeChecksum };`)(...Object.values(all));
}

let seed = 42; // sequência fixa: uma falha repete-se sempre
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const pick = <T>(list: T[]) => list[random(list.length)];

function same(code: string, old: Original, data: LegacyData) {
  const expected = old.decodeOrderCode(code);
  const actual = decodeOrderCode(code, data);
  assert.deepEqual(actual, expected, code);
  assert.deepEqual(orderTotals(actual.items, data), old.orderTotals(expected.items), code);
  return actual;
}
const valid = (order: LegacyOrder) => order.items.length > 0 && order.checksumOk && !order.errors.length;
const seal = (body: string, old: Original) => `BF-${body}-${old.codeChecksum(body)}`;

function randomOrders(data: LegacyData, rounds: number) {
  const old = original(data);
  const week = data.WEEKS[Object.keys(data.WEEKS).sort().pop()!];
  const all = [...data.BASES, ...data.SIDES, ...data.PROTS].map((i) => i[0]);
  const makers = [
    () => `marmita:${pick(all)}+${pick(all)}+${pick(all)}:${pick(["M", "L"])}`,
    () => `week:${1 + random(week.marmitas.length)}:${pick(["M", "L"])}`,
    () => `poke:${pick(data.POKE_TYPES)[0]}:${pick(data.POKE_BASES)[0]}:${data.POKE_INGS.map((i) => [random(1000), i[0]] as const).sort((a, b) => a[0] - b[0]).slice(0, random(11)).map((i) => i[1]).join(",")}`,
    () => `DOCE:${pick(data.DESSERTS)[0]}`,
    ...(week.sopas.length ? [() => `SOPA:${pick(week.sopas)[0]}`] : []),
    ...(week.sumos.length ? [() => `SUMO:${pick(week.sumos)[0]}`] : []),
  ];
  const kinds = new Set<string>(), zones = new Set<string | undefined>();
  for (let i = 0; i < rounds; i++) {
    const order = Array.from({ length: 1 + random(6) }, () => ({ key: pick(makers)(), qty: pick([1, 1, 2, 3, 7, 10, 23, 61, 999]) }));
    const zone = pick([null, ...data.ZONES.map((z) => z[0])]);
    const code = old.encodeOrderCode(order, zone);
    assert.ok(code, JSON.stringify(order));
    const result = same(code, old, data);
    assert.ok(valid(result), code);
    result.items.forEach((item) => kinds.add(item.kind));
    zones.add(result.zone?.[0]);
  }
  assert.equal(kinds.size, makers.length);
  assert.equal(zones.size, data.ZONES.length + 1);
}

test("3000 encomendas geradas dão o mesmo que o site antigo", options, () => randomOrders(DADOS_ANTIGOS, 3000));

test("sumos e extras, que os dados reais quase não têm", options, () => {
  const extras = <T extends [string, number, ...unknown[]]>(list: T[]) => list.map((item, i) => [item[0], (i % 4) * 0.35, ...item.slice(2)] as unknown as T);
  randomOrders({
    ...DADOS_ANTIGOS,
    WEEKS: { "2026-50": { marmitas: ["Prato A", "Prato B"], sopas: [["Caldo", 0.7]], sumos: [["Laranja", 0], ["Detox", 1.15]] } },
    POKE_BASES: extras(DADOS_ANTIGOS.POKE_BASES), POKE_INGS: extras(DADOS_ANTIGOS.POKE_INGS), DESSERTS: extras(DADOS_ANTIGOS.DESSERTS),
  }, 1000);
});

test("todas as semanas, com e sem o segmento W", options, () => {
  const old = original(DADOS_ANTIGOS);
  for (const [key, week] of Object.entries(DADOS_ANTIGOS.WEEKS)) {
    const items = [...week.marmitas.map((_, i) => `2S${i + 1}${i % 2 ? "M" : "L"}`), ...week.sopas.map((_, i) => `Z${i + 1}`), ...week.sumos.map((_, i) => `U${i + 1}`)];
    const result = same(seal([`W${key.slice(2, 4)}${key.slice(5)}`, ...items, "E1"].join("-"), old), old, DADOS_ANTIGOS);
    assert.ok(valid(result), key);
    assert.equal(result.weekKey, key);
  }
  assert.ok(valid(same(seal("S1M", old), old, DADOS_ANTIGOS)));
});

test("formato antigo de poke", options, () => {
  const old = original(DADOS_ANTIGOS);
  for (const type of "SAFT") for (const base of "AQ") for (const ings of ["", "1", "0", "123", "1234567890"])
    assert.ok(valid(same(seal(`3K${type}${base}${ings}`, old), old, DADOS_ANTIGOS)));
  assert.match(decodeOrderCode(seal("KSA0", old)).items[0].desc, /Cebola Frita/);
});

test("códigos inválidos e variações toleradas", options, () => {
  const old = original(DADOS_ANTIGOS);
  const good = seal("W2643-2S1M-B1A1P1L-E2", old);
  const bad = ["", "   ", "BF-", "BF-X", good.slice(0, -1), good.slice(0, -4), `${good.slice(0, -1)}${good.endsWith("0") ? "1" : "0"}`,
    ...["B999A1P1M", "S99M", "K9B1", "K1B9", "K1B1I99", "K1B1I1..2", "KSX", "D99", "Z99", "U1", "E99-D1", "W2699-S1M", "W2699", "E1", "??", "<script>", "12"].map((body) => seal(body, old))];
  for (const code of bad) assert.ok(!valid(same(code, old, DADOS_ANTIGOS)), code);
  for (const input of [null, undefined]) assert.ok(!valid(decodeOrderCode(input)));

  const variations = [good, good.toLowerCase(), good.replace("BF-", ""), good.replace("BF-", "BF"), ` ${good.replaceAll("-", " - ")}\n`, good.replaceAll("-", "–"), good.replaceAll("-", "—")];
  for (const code of variations) assert.ok(valid(same(code, old, DADOS_ANTIGOS)), code);
});

test("limites: um link forjado dá erro logo, sem contas", options, () => {
  const old = original(DADOS_ANTIGOS);
  assert.ok(valid(decodeOrderCode(seal("999D1", old))));
  for (const body of ["1000D1", `${"9".repeat(21)}D1`, `${"9".repeat(400)}S1M`]) {
    const result = decodeOrderCode(seal(body, old));
    assert.equal(result.items.length, 0);
    assert.equal(result.errors.length, 1);
  }
  const long = seal(Array(700).fill("D1").join("-"), old);
  assert.ok(long.length > 2000);
  assert.deepEqual(decodeOrderCode(long).errors, ["Código demasiado longo."]);
});

test("semanas repetidas em semanas.js: detetadas, e vale o último bloco", () => {
  assert.ok(semanaRepetida("2026-42") && semanaRepetida("2026-48"));
  assert.ok(!semanaRepetida("2026-43") && !semanaRepetida("2099-01"));
  const source = readFileSync("data/semanas.js", "utf8");
  const lastBlock = source.slice(source.lastIndexOf("'2026-42':"));
  const firstDish = lastBlock.match(/marmitas:\s*\[\s*'([^']+)'/)![1];
  assert.equal(DADOS_ANTIGOS.WEEKS["2026-42"].marmitas[0], firstDish);
  assert.notEqual(source.indexOf("'2026-42':"), source.lastIndexOf("'2026-42':"));
});
