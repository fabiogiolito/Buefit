import assert from "node:assert/strict";
import test from "node:test";
import { csvMoney, csvPhone, csvText, toCsv } from "./csv.ts";
import { change, defaultUnit, parsePeriod, periodDays, presets, previousPeriod } from "./period.ts";

const p = (from: string, to: string) => ({ from, to });

test("período anterior: meses completos com meses completos, o resto com os mesmos dias", () => {
  assert.deepEqual(previousPeriod(p("2026-10-01", "2026-10-31")), p("2026-09-01", "2026-09-30"));
  assert.deepEqual(previousPeriod(p("2026-01-01", "2026-12-31")), p("2025-01-01", "2025-12-31"));
  assert.deepEqual(previousPeriod(p("2026-01-01", "2026-03-31")), p("2025-10-01", "2025-12-31"));
  assert.deepEqual(previousPeriod(p("2026-03-01", "2026-03-31")), p("2026-02-01", "2026-02-28"));
  assert.deepEqual(previousPeriod(p("2028-02-01", "2028-02-29")), p("2028-01-01", "2028-01-31"));
  assert.deepEqual(previousPeriod(p("2027-02-01", "2027-02-28")), p("2027-01-01", "2027-01-31"));
  // Fevereiro bissexto até dia 28 não é um mês completo.
  assert.deepEqual(previousPeriod(p("2028-02-01", "2028-02-28")), p("2028-01-04", "2028-01-31"));
  // 28 dias a apanhar a mudança da hora de 25/10/2026.
  assert.deepEqual(previousPeriod(p("2026-10-05", "2026-11-01")), p("2026-09-07", "2026-10-04"));
  assert.equal(periodDays(p("2026-10-24", "2026-10-26")), 3);
});

test("período do URL: o que não serve volta aos últimos 28 dias", () => {
  const usual = p("2026-12-03", "2026-12-30");
  assert.deepEqual(parsePeriod("2026-10-01", "2026-10-31", "2026-12-30"), p("2026-10-01", "2026-10-31"));
  for (const [from, to] of [[undefined, undefined], ["2026-10-31", "2026-10-01"], ["2026-02-30", "2026-03-01"], ["2026-10-01", null], ["1026-10-01", "2026-10-01"], ["2001-01-01", "2026-10-01"], [["2026-10-01"], "x"]])
    assert.deepEqual(parsePeriod(from, to, "2026-12-30"), usual);
  assert.equal(periodDays(usual), 28);
  assert.deepEqual(Object.fromEntries(presets("2027-01-03").map((x) => [x.key, x.period])), {
    semana: p("2026-12-28", "2027-01-03"), "28-dias": p("2026-12-07", "2027-01-03"), mes: p("2027-01-01", "2027-01-31"), "mes-passado": p("2026-12-01", "2026-12-31"), ano: p("2027-01-01", "2027-12-31"),
  });
});

test("agrupamento por omissão e variação", () => {
  assert.deepEqual([p("2026-10-01", "2026-10-31"), p("2026-10-01", "2026-11-01"), p("2026-01-01", "2026-07-01"), p("2026-01-01", "2026-07-02")].map(defaultUnit), ["dia", "semana", "semana", "mes"]);
  assert.deepEqual([change(12430, 1310), change(0, 100), change(5, 0), change(5, 5)], [849, -100, null, 0]);
});

test("CSV: formato, aspas, quebras de linha e fórmulas", () => {
  assert.equal(toCsv(["Nome", "Valor"], [[csvText('a;"b"'), csvMoney(123456)]]), '\uFEFF"Nome";"Valor"\r\n"a;""b""";1234,56\r\n');
  assert.deepEqual([...Buffer.from(toCsv(["x"], []))].slice(0, 3), [0xef, 0xbb, 0xbf]);
  assert.equal(csvText("Rua A\r\n2.º\nesq."), '"Rua A 2.º esq."');
  assert.equal(csvText(null), '""');
  assert.equal(csvText('=HYPERLINK("http://x";"y")'), `"'=HYPERLINK(""http://x"";""y"")"`);
  for (const text of ["+351912345678", " =1+1", "-2", "@SUM(A1)", "\tx", "  \tx", "\n=1", "\u00a0=1", "＝1", "＋1", "－1", "＠x"]) assert.match(csvText(text), /^"'/, JSON.stringify(text));
  for (const text of ["Ana", "2 - 1", " Rua", "a=1"]) assert.doesNotMatch(csvText(text), /'/, text);
  assert.deepEqual([csvMoney(-200), csvMoney(-0), csvMoney(5)], ["-2,00", "0,00", "0,05"]);
  assert.deepEqual(["+351912345678", "+447911123456", "+12025550123", null].map(csvPhone), ['"(+351) 912 345 678"', '"(+44) 791 112 3456"', '"(+1) 202 555 0123"', '""']);
});
