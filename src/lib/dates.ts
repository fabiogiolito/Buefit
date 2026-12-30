/* Datas de calendário são sempre texto 'AAAA-MM-DD' (como o Postgres as devolve), sem fuso horário.
   Instantes (createdAt, paidAt…) são Date e mostram-se em Europe/Lisbon. */

export const TIME_ZONE = "Europe/Lisbon";

const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(utc(value).getTime()) && iso(utc(value)) === value;
}

/* Uma data que se aceita de um endereço ou formulário: válida e deste século. */
export const isDay = (value: unknown): value is string => typeof value === "string" && value.startsWith("20") && isDate(value);

/* Data e hora de parede em Lisboa: { date: '2026-12-29', time: '17:05' } */
export function lisbonNow(now = new Date()): { date: string; time: string } {
  const [date, time] = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(now).split(" ");
  return { date, time };
}

/* O contrário: o instante de uma data e hora de parede em Lisboa. Quando a hora recua, a que se repete é a
   primeira das duas; quando avança, a que não existe passa para a seguinte (01:30 → 02:30). */
export function lisbonInstant(date: string, time: string): Date {
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  const summer = new Date(asUtc - 36e5);
  const wall = lisbonNow(summer);
  return wall.date === date && wall.time === time ? summer : new Date(asUtc);
}

/* 'AAAA-MM-DDTHH:MM' em Lisboa, o formato de <input type="datetime-local">. */
export function toLisbonInput(instant: Date): string {
  const { date, time } = lisbonNow(instant);
  return `${date}T${time}`;
}
export function fromLisbonInput(value: string): Date | null {
  const [, date, time] = value.match(/^(20\d{2}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d)$/) ?? [];
  return date && isDate(date) ? lisbonInstant(date, time) : null;
}

export function addDays(date: string, days: number): string {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}

/* 1 = segunda … 7 = domingo */
export const weekday = (date: string) => utc(date).getUTCDay() || 7;
export const WEEKDAYS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

/* [1, 3] → 'Segunda e quarta' */
export function weekdaysText(days: number[]): string {
  const names = new Intl.ListFormat("pt-PT").format(days.map((d) => WEEKDAYS[d - 1].toLowerCase()));
  return names.charAt(0).toUpperCase() + names.slice(1);
}

export function isoWeek(date: string): { year: number; week: number } {
  const thursday = utc(addDays(date, 4 - weekday(date)));
  const year = thursday.getUTCFullYear();
  return { year, week: Math.ceil(((thursday.getTime() - Date.UTC(year, 0, 1)) / 864e5 + 1) / 7) };
}

/* Segunda-feira de uma semana ISO */
export function weekStart(year: number, week: number): string {
  const jan4 = `${year}-01-04`;
  return addDays(jan4, 1 - weekday(jan4) + (week - 1) * 7);
}

export function addWeeks(year: number, week: number, count: number): { year: number; week: number } {
  return isoWeek(addDays(weekStart(year, week), count * 7));
}

/* 'terça-feira, 29 de dezembro' (long) · 'ter., 29/12' (short) · '29/12/2026' (numeric) */
export function formatDate(date: string, style: "long" | "short" | "numeric" = "long"): string {
  const options: Intl.DateTimeFormatOptions =
    style === "long" ? { weekday: "long", day: "numeric", month: "long" }
    : style === "short" ? { weekday: "short", day: "2-digit", month: "2-digit" }
    : { day: "2-digit", month: "2-digit", year: "numeric" };
  return new Intl.DateTimeFormat("pt-PT", { ...options, timeZone: "UTC" }).format(utc(date));
}

/* 'Segunda-feira, 4 de janeiro de 2027' */
export function fullDate(date: string): string {
  const text = formatDate(date);
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} de ${date.slice(0, 4)}`;
}

/* 'Segunda, 4 jan' · 'Hoje, segunda, 4 jan' · 'Segunda, 4 jan 2027', se o ano não for o atual */
export function shortDay(date: string, today: string): string {
  const name = WEEKDAYS[weekday(date) - 1];
  const month = new Intl.DateTimeFormat("pt-PT", { month: "short", timeZone: "UTC" }).format(utc(date)).replace(".", "");
  const text = `${name}, ${Number(date.slice(8))} ${month}${date.slice(0, 4) === today.slice(0, 4) ? "" : ` ${date.slice(0, 4)}`}`;
  const near = date === today ? "Hoje" : date === addDays(today, 1) ? "Amanhã" : null;
  return near ? `${near}, ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
}

/* '29/12/2026, 17:05' */
export function formatDateTime(instant: Date): string {
  return new Intl.DateTimeFormat("pt-PT", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(instant);
}

/* 'quinta-feira, 31 de dezembro, às 18:00' */
export const formatMoment = (instant: Date) => `${formatDate(lisbonNow(instant).date)}, às ${lisbonNow(instant).time}`;

/* '17:05' em Lisboa */
export const formatTime = (instant: Date) => lisbonNow(instant).time;

/* '14/01 às 10:20' em Lisboa */
export function shortMoment(instant: Date): string {
  const { date, time } = lisbonNow(instant);
  return `${date.slice(8)}/${date.slice(5, 7)} às ${time}`;
}

/* 'hoje' · 'amanhã' · 'na quinta-feira, 14 de janeiro' · 'no sábado, 16 de janeiro' */
export function whenText(date: string, today: string): string {
  if (date === today) return "hoje";
  if (date === addDays(today, 1)) return "amanhã";
  return `${weekday(date) > 5 ? "no" : "na"} ${formatDate(date)}`;
}

/* '14 de janeiro' · '1 a 15 de agosto' · '28 de dezembro a 3 de janeiro'. Com `year`: '11 a 17 de janeiro de 2027'. */
export function formatRange(from: string, to: string, year = false): string {
  const month = (date: string) => ` de ${new Intl.DateTimeFormat("pt-PT", { month: "long", timeZone: "UTC" }).format(utc(date))}`;
  const [y1, y2] = [from, to].map((date) => (year ? ` de ${date.slice(0, 4)}` : ""));
  const end = `${Number(to.slice(8))}${month(to)}${y2}`;
  if (from === to) return end;
  return `${Number(from.slice(8))}${from.slice(0, 7) === to.slice(0, 7) ? "" : `${month(from)}${y1 === y2 ? "" : y1}`} a ${end}`;
}

/* Vários dias, por ordem: 'de segunda, 4 a sexta, 8 de janeiro' · 'de segunda, 4 a terça, 5 e de quinta, 7 a sexta, 8 de janeiro'
   · 'na segunda, 4; na quarta, 6 e na sexta, 8 de janeiro'. Os dias que faltam pelo meio nunca ficam dentro de um intervalo. */
export function datesText(dates: string[]): string {
  const runs: string[][] = [];
  for (const date of dates) {
    const run = runs.at(-1);
    if (run && addDays(run.at(-1)!, 1) === date) run[1] = date;
    else runs.push([date]);
  }
  const named = runs.flat();
  // O mês só se diz na última data de cada mês.
  const name = (date: string) => {
    const text = formatDate(date).replace("-feira", "");
    return named[named.indexOf(date) + 1]?.slice(0, 7) === date.slice(0, 7) ? text.split(" de ")[0] : text;
  };
  const parts = runs.map(([from, to]) => (to ? `de ${name(from)} a ${name(to)}` : `${weekday(from) > 5 ? "no" : "na"} ${name(from)}`));
  return [parts.slice(0, -1).join("; "), ...parts.slice(-1)].filter(Boolean).join(" e ");
}
