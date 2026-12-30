/* Menu da semana: escolha da semana, intervalo de datas e limpeza dos nomes dos pratos. */
import { addDays, addWeeks, formatDate, isoWeek, weekStart } from "./dates.ts";

export type Week = { year: number; week: number };
export const weekKey = ({ year, week }: Week) => `${year}-${String(week).padStart(2, "0")}`; // '2026-53'; ordena bem como texto

export function parseWeekKey(key: string): Week | null {
  const match = key.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const value = { year: Number(match[1]), week: Number(match[2]) };
  // Recusa semanas que não existem nesse ano (2027-53)
  return value.week >= 1 && weekKey(isoWeek(weekStart(value.year, value.week))) === key ? value : null;
}

/* Primeiro e último dia de um menu, os dois incluídos. */
export type Period = { startsOn: string; endsOn: string };

/* O intervalo proposto para uma semana: de segunda a domingo. */
export function weekPeriod({ year, week }: Week): Period {
  const startsOn = weekStart(year, week);
  return { startsOn, endsOn: addDays(startsOn, 6) };
}
export const inPeriod = (date: string, { startsOn, endsOn }: Period) => date >= startsOn && date <= endsOn;

/* '10 a 16 ago 2026' · '31 ago a 6 set 2026' · '28 dez 2026 a 3 jan 2027' */
export function periodText({ startsOn: start, endsOn: end }: Period): string {
  const month = (date: string) => new Intl.DateTimeFormat("pt-PT", { month: "short", timeZone: "UTC" }).format(new Date(date)).replace(".", "");
  const [y1, m1, y2, m2] = [start.slice(0, 4), month(start), end.slice(0, 4), month(end)];
  const from = y1 !== y2 ? ` ${m1} ${y1}` : m1 !== m2 ? ` ${m1}` : "";
  return `${Number(start.slice(8))}${from} a ${Number(end.slice(8))} ${m2} ${y2}`;
}
export const menuLabel = (menu: Week & Period) => `Semana ${menu.week} · ${periodText(menu)}`;
export const weekLabel = (w: Week) => menuLabel({ ...w, ...weekPeriod(w) });

export type MenuState = "rascunho" | "agendado" | "no-site" | "terminado";
export function menuState(menu: Period & { status: "rascunho" | "publicado" }, today: string): MenuState {
  if (menu.status === "rascunho") return "rascunho";
  return today < menu.startsOn ? "agendado" : today > menu.endsOn ? "terminado" : "no-site";
}

/* Onde está o menu em relação ao site, numa frase. */
export const stateText = (state: MenuState, { startsOn, endsOn }: Period) => ({
  rascunho: "Está em rascunho.",
  agendado: `Entra no site ${formatDate(startsOn)}, à meia-noite.`,
  "no-site": `Está no site até ${formatDate(endsOn)}, inclusive.`,
  terminado: `Terminou ${formatDate(endsOn)} e já não aparece no site.`,
})[state];

/* Aviso no admin quando o dia de entrega fica fora do intervalo do menu de algum prato; não impede de gravar. */
export function menuDayWarning(date: string, menus: (Week & Period)[]): string | null {
  const outside = menus.filter((menu) => !inPeriod(date, menu));
  return outside.length ? `Dia fora das datas do menu: ${outside.map(menuLabel).join("; ")}.` : null;
}

/* A semana atual se ainda não tiver menu; senão a primeira seguinte sem menu. `taken` são chaves de weekKey(). */
export function proposeWeek(today: string, taken: string[]): Week {
  let candidate: Week = isoWeek(today);
  while (taken.includes(weekKey(candidate))) candidate = addWeeks(candidate.year, candidate.week, 1);
  return candidate;
}

/* Da semana atual às 8 seguintes */
export function weekChoices(today: string): Week[] {
  const { year, week } = isoWeek(today);
  return Array.from({ length: 9 }, (_, i) => addWeeks(year, week, i));
}

/* Dois nomes são o mesmo prato se só diferirem em maiúsculas, acentos, pontuação ou espaços. */
export const dishKey = (name: string) =>
  name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function cleanDish(line: string): string {
  const quotes = "\"'“”‘’«»`";
  let text = line.trim();
  for (let before = ""; before !== text;) {
    before = text;
    text = text
      .replace(/^(?:\d{1,3}\s*[.)](?!\d)|\d{1,3}\s*[-–—](?=\s)|[-–—•·*])\s*/, "") // '1.' '2)' '3 -' '•'
      .replace(new RegExp(`^[${quotes},;]+|[${quotes},;]+$`, "g"), "")
      .trim();
  }
  text = text.replace(/\s+/g, " ").replace(/ ,/g, ",").replace(/,(?=[^\s\d])|(?<!\d),(?=\d)/g, ", ");
  return text.charAt(0).toLocaleUpperCase("pt-PT") + text.slice(1);
}

export const cleanDishes = (text: string) => text.split(/\r?\n/).map(cleanDish).filter(Boolean);
