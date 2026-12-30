/* CSV para o Excel português: UTF-8 com BOM, `;`, CRLF e vírgula decimal.
   Cada célula passa por uma destas funções, que já devolvem o texto pronto a escrever. */
import { formatDate } from "./dates.ts";
import { euroInput } from "./format.ts";

/* Uma folha de cálculo lê como fórmula o texto que começa por um destes caracteres. O `'` impede-o. */
const FORMULA = /^\s*[=+\-@＝＋－＠]|^[^\S\t]*\t/;

export function csvText(value: string | null): string {
  const raw = value ?? "";
  const safe = (FORMULA.test(raw) ? `'${raw}` : raw).replace(/\r\n|[\r\n\u2028\u2029]/g, " ");
  return `"${safe.replaceAll('"', '""')}"`;
}
export const csvMoney = (cents: number) => euroInput(cents + 0); // + 0: um desconto a zero chega como -0
export const csvNumber = (value: number) => String(value);
export const csvDate = (date: string) => formatDate(date, "numeric");

/* '+351912345678' → '(+351) 912 345 678': nem fórmula nem número. Indicativos de 1, 2 ou 3 algarismos, segundo a UIT. */
const DIAL = /^\+(1|7|2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]|\d{3})(\d+)$/;
export function csvPhone(phone: string | null): string {
  const [, dial, number] = phone?.match(DIAL) ?? [];
  return csvText(number ? `(+${dial}) ${number.replace(/(\d{3})(?=\d{3})/g, "$1 ")}` : phone);
}

export const toCsv = (header: string[], rows: string[][]) =>
  `\uFEFF${[header.map(csvText), ...rows].map((row) => `${row.join(";")}\r\n`).join("")}`;
