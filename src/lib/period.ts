/* Período das estatísticas: datas 'AAAA-MM-DD', as duas incluídas. Só contas de calendário, sem horas nem fusos. */
import { addDays, formatDate, isDate, weekday } from "./dates.ts";

export type Period = { from: string; to: string };
export type Unit = "dia" | "semana" | "mes";

export const MAX_DAYS = 5 * 366; // as tabelas têm uma linha por dia

const days = (date: string) => Date.parse(`${date}T00:00:00Z`) / 864e5;
export const periodDays = ({ from, to }: Period) => days(to) - days(from) + 1;

/* Primeiro dia do mês de `date`, `months` meses depois. */
function monthStart(date: string, months = 0): string {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 10);
}
const fullMonths = (from: string, count: number): Period => ({ from: monthStart(from), to: addDays(monthStart(from, count), -1) });

export function presets(today: string): { key: string; label: string; period: Period }[] {
  const monday = addDays(today, 1 - weekday(today));
  return [
    { key: "semana", label: "Esta semana", period: { from: monday, to: addDays(monday, 6) } },
    { key: "28-dias", label: "Últimos 28 dias", period: { from: addDays(today, -27), to: today } },
    { key: "mes", label: "Este mês", period: fullMonths(today, 1) },
    { key: "mes-passado", label: "Mês passado", period: fullMonths(monthStart(today, -1), 1) },
    { key: "ano", label: "Este ano", period: fullMonths(`${today.slice(0, 4)}-01-01`, 12) },
  ];
}

const isValid = ({ from, to }: Period) => [from, to].every((d) => isDate(d) && d.startsWith("20")) && from <= to && periodDays({ from, to }) <= MAX_DAYS;

/* Do URL. Datas inválidas, trocadas ou a mais de cinco anos voltam aos últimos 28 dias. */
export function parsePeriod(from: unknown, to: unknown, today: string): Period {
  const asked = { from: String(from), to: String(to) };
  return isValid(asked) ? asked : presets(today)[1].period;
}

/* Meses completos comparam com o mesmo número de meses completos; o resto, com os mesmos dias imediatamente antes. */
export function previousPeriod(period: Period): Period {
  const { from, to } = period;
  if (from === monthStart(from) && addDays(to, 1) === monthStart(to, 1)) {
    const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
    return fullMonths(monthStart(from, -months), months);
  }
  return { from: addDays(from, -periodDays(period)), to: addDays(from, -1) };
}

export function defaultUnit(period: Period): Unit {
  const count = periodDays(period);
  return count <= 31 ? "dia" : count <= 26 * 7 ? "semana" : "mes";
}

/* '01/10/2026 a 31/10/2026' */
export const periodLabel = ({ from, to }: Period) => (from === to ? formatDate(from, "numeric") : `${formatDate(from, "numeric")} a ${formatDate(to, "numeric")}`);

/* 'sex., 16/10' · 'Semana de 12/10/2026' · 'outubro de 2026'. `start` é o primeiro dia do grupo. */
export function unitLabel(unit: Unit, start: string): string {
  if (unit === "dia") return formatDate(start, "short");
  if (unit === "semana") return `Semana de ${formatDate(start, "numeric")}`;
  return new Intl.DateTimeFormat("pt-PT", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${start}T00:00:00Z`));
}

/* Variação arredondada em %, ou null quando não há com que comparar. */
export const change = (current: number, previous: number) => (previous === 0 ? null : Math.round(((current - previous) / previous) * 100));
