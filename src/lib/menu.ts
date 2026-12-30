/* Menu da semana: escolha da semana, dias de entrega, encomendas e limpeza dos nomes dos pratos. */
import { addDays, addWeeks, formatDate, formatMoment, isDate, isoWeek, lisbonInstant, lisbonNow, toLisbonInput, weekStart } from "./dates.ts";
import { cutoffInstant, deliveryDates, previousCutoff, type DeliveryPlan } from "./delivery.ts";

export type Week = { year: number; week: number };
export const weekKey = ({ year, week }: Week) => `${year}-${String(week).padStart(2, "0")}`; // '2026-53'; ordena bem como texto

export function parseWeekKey(key: string): Week | null {
  const match = key.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const value = { year: Number(match[1]), week: Number(match[2]) };
  // Recusa semanas que não existem nesse ano (2027-53)
  return value.week >= 1 && weekKey(isoWeek(weekStart(value.year, value.week))) === key ? value : null;
}

/* Primeiro e último dia de entrega de um menu, os dois incluídos. */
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

/* ---------- Encomendas ---------- */

/* ordersFrom: o instante em que o menu começa a aceitar encomendas, normalmente antes do primeiro dia de entrega. */
export type MenuTimes = Period & { id: number; status: "rascunho" | "publicado"; ordersFrom: Date };

/* O menu que está no site: dos publicados que já aceitam encomendas e ainda não acabaram, o que tem as entregas
   mais tarde. É a única regra; em SQL só se repete em extraRanking(), em src/db/stats.ts. */
export function activeMenu<T extends MenuTimes>(menus: T[], now: Date): T | null {
  const today = lisbonNow(now).date;
  return menus.filter((m) => m.status === "publicado" && m.ordersFrom <= now && m.endsOn >= today)
    .reduce<T | null>((last, m) => (last && last.startsOn > m.startsOn ? last : m), null);
}

/* Entre que instantes se consegue mesmo encomendar um menu publicado: desde que abre (e o primeiro dia de entrega cabe
   no horizonte da loja) até ao prazo do último dia de entrega ou até abrir um menu com entregas mais tarde.
   null = nunca. Não conta com os dias cheios. */
export function orderWindow(menu: MenuTimes, menus: MenuTimes[], plan: DeliveryPlan): { from: Date; to: Date } | null {
  const days = deliveryDates(menu.startsOn, menu.endsOn, plan);
  if (!days.length) return null;
  const inHorizon = lisbonInstant(addDays(days[0], -plan.rules.horizonDays), "00:00");
  const from = menu.ordersFrom > inHorizon ? menu.ordersFrom : inHorizon;
  const next = menus.filter((m) => m.status === "publicado" && m.id !== menu.id && m.startsOn > menu.startsOn).map((m) => m.ordersFrom);
  const to = new Date(Math.min(...[cutoffInstant(plan.rules, days.at(-1)!), ...next].map(Number)));
  return from < to ? { from, to } : null;
}

/* Períodos, de agora em diante, em que ninguém consegue encomendar pratos da semana antes de abrir um menu já publicado. */
export type OrderGap = { from: Date; to: Date; before: number }; // before: o menu que acaba com a espera
export function orderGaps(menus: MenuTimes[], plan: DeliveryPlan, now: Date): OrderGap[] {
  const windows = menus.filter((m) => m.status === "publicado").flatMap((m) => ({ id: m.id, ...orderWindow(m, menus, plan) }))
    .filter((w): w is { id: number; from: Date; to: Date } => !!w.to && w.to > now).sort((a, b) => Number(a.from) - Number(b.from));
  const gaps: OrderGap[] = [];
  let covered = now;
  for (const { id, from, to } of windows) {
    if (from > covered) gaps.push({ from: covered, to: from, before: id });
    if (to > covered) covered = to;
  }
  return gaps;
}
export const gapText = ({ from, to }: OrderGap, now: Date) =>
  `${from > now ? `De ${formatMoment(from)}, até ${formatMoment(to)}` : `Até ${formatMoment(to)}`}, ninguém consegue encomendar pratos da semana.`;

/* O que a equipa deve saber antes de publicar este menu com estas datas. Só avisa, não impede. */
export function menuWarnings(menu: MenuTimes, menus: MenuTimes[], plan: DeliveryPlan, now: Date): string[] {
  if (menu.endsOn < lisbonNow(now).date) return [];
  const window = orderWindow(menu, menus, plan);
  if (!window) return [deliveryDates(menu.startsOn, menu.endsOn, plan).length ? "Com estas datas ninguém vai conseguir encomendar este menu." : "Não há entregas em nenhum destes dias."];
  return orderGaps(menus, plan, now).filter((gap) => gap.before === menu.id || +gap.from === +window.to).map((gap) => gapText(gap, now));
}

/* As datas como estão no formulário do admin. ordersFrom: 'AAAA-MM-DDTHH:MM', em Lisboa. */
export type MenuDates = Period & { ordersFrom: string; ordersFromEdited: boolean };
export const isPeriod = ({ startsOn, endsOn }: Period) => [startsOn, endsOn].every((date) => isDate(date) && date.startsWith("20")) && startsOn <= endsOn;
export const proposedOrdersFrom = (plan: DeliveryPlan, startsOn: string) => toLisbonInput(previousCutoff(plan, startsOn));

/* Mudar as datas: enquanto ninguém mexer na hora das encomendas, ela acompanha o primeiro dia de entrega. */
export function changeDates(dates: MenuDates, change: Partial<Period> | { ordersFrom: string }, plan: DeliveryPlan): MenuDates {
  if ("ordersFrom" in change) return { ...dates, ordersFrom: change.ordersFrom, ordersFromEdited: true };
  const next = { ...dates, ...change };
  const follows = !next.ordersFromEdited && next.startsOn !== dates.startsOn && isPeriod({ startsOn: next.startsOn, endsOn: next.startsOn });
  return follows ? { ...next, ordersFrom: proposedOrdersFrom(plan, next.startsOn) } : next;
}

export type MenuState = "rascunho" | "agendado" | "no-site" | "em-entrega" | "terminado";
export const menuStateLabels: Record<MenuState, string> = { rascunho: "Rascunho", agendado: "Agendado", "no-site": "No site", "em-entrega": "Em entrega", terminado: "Terminado" };

/* Em que ponto está o menu, entre todos, e a frase que o diz. */
export function menuState(menu: MenuTimes, menus: MenuTimes[], plan: DeliveryPlan, now: Date): { state: MenuState; text: string } {
  if (menu.status === "rascunho") return { state: "rascunho", text: "Está em rascunho." };
  const today = lisbonNow(now).date;
  const last = deliveryDates(menu.startsOn, menu.endsOn, plan).at(-1) ?? menu.endsOn;
  const active = activeMenu(menus, now);
  if (active?.id === menu.id) {
    const window = orderWindow(menu, menus, plan);
    return { state: "no-site", text: window && window.to > now ? `Está no site e aceita encomendas até ${formatMoment(window.to)}.` : "Está no site, mas já não há dias de entrega para encomendar." };
  }
  const replaced = !!active && active.startsOn > menu.startsOn;
  if (today > menu.endsOn || (replaced && today > last)) return { state: "terminado", text: `As entregas acabaram ${formatDate(last)}. Já não aparece no site.` };
  if (!replaced) return { state: "agendado", text: `Aceita encomendas a partir de ${formatMoment(menu.ordersFrom)}.` };
  return { state: "em-entrega", text: `Em entrega, já não aceita encomendas. A última entrega é ${formatDate(last)}.` };
}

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
