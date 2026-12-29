/* Datas de calendário são sempre texto 'AAAA-MM-DD' (como o Postgres as devolve), sem fuso horário.
   Instantes (createdAt, paidAt…) são Date e mostram-se em Europe/Lisbon. */

export const TIME_ZONE = "Europe/Lisbon";

const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(utc(value).getTime()) && iso(utc(value)) === value;
}

/* Data e hora de parede em Lisboa: { date: '2026-12-29', time: '17:05' } */
export function lisbonNow(now = new Date()): { date: string; time: string } {
  const [date, time] = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(now).split(" ");
  return { date, time };
}

export function addDays(date: string, days: number): string {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}

/* 1 = segunda … 7 = domingo */
export const weekday = (date: string) => utc(date).getUTCDay() || 7;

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

/* '29/12/2026, 17:05' */
export function formatDateTime(instant: Date): string {
  return new Intl.DateTimeFormat("pt-PT", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(instant);
}
