import { isConfirmed } from "./credits.ts";
import { addDays, formatDate, lisbonInstant, lisbonNow, weekday } from "./dates.ts";
import type { OrderStatus } from "./orders.ts";

export type DeliveryRules = {
  weekdays: number[]; // 1 = segunda … 7 = domingo
  dailyCapacity: number;
  minDays: number;
  cutoffTime: string; // 'HH:MM'
  horizonDays: number;
};
export type DeliveryException = { date: string; closed: boolean; capacity: number | null; note?: string | null };

export type DeliveryDay = {
  date: string;
  available: boolean;
  /* antecedencia: já não dá tempo · fechado: dia sem entregas · cheio: capacidade esgotada */
  reason: "antecedencia" | "fechado" | "cheio" | null;
  capacity: number;
  booked: number;
};

/* A hora limite de um dia de entrega, em hora de parede de Lisboa: aceita-se enquanto for antes disto. */
export const cutoffFor = (rules: Pick<DeliveryRules, "minDays" | "cutoffTime">, date: string) => ({ date: addDays(date, -rules.minDays), time: rules.cutoffTime.slice(0, 5) });

/* Primeiro dia que ainda se pode escolher. "Até às 18h do dia anterior" = minDays 1, cutoffTime 18:00.
   Compara texto com texto, sem somar horas nem passar por UTC, por isso a mudança da hora não interfere.
   Limitação aceite: na noite em que a hora recua, uma hora limite entre a 01:00 e as 02:00 acontece duas
   vezes. Fecha na primeira, reabre quando o relógio recua e volta a fechar na segunda. */
export function firstDeliveryDate(rules: DeliveryRules, now = new Date()): string {
  const { date, time } = lisbonNow(now);
  return addDays(date, rules.minDays + (time >= rules.cutoffTime.slice(0, 5) ? 1 : 0));
}

/* O único sítio que decide se um dia tem entregas, e quantas. A exceção da data ganha ao dia da semana. */
function dayPlan(date: string, rules: DeliveryRules, exceptions: DeliveryException[]) {
  const exception = exceptions.find((e) => e.date === date);
  const closed = exception ? exception.closed : !rules.weekdays.includes(weekday(date));
  return { exception, closed, capacity: closed ? 0 : (exception?.capacity ?? rules.dailyCapacity) };
}

/* Todos os dias desde hoje até ao horizonte, com o motivo quando não estão disponíveis.
   booked = pedidos não cancelados por data. Uma exceção com closed = false abre o dia mesmo
   que o dia da semana não esteja disponível. */
export function deliveryDays(input: {
  rules: DeliveryRules;
  exceptions: DeliveryException[];
  booked: Record<string, number>;
  now?: Date;
}): DeliveryDay[] {
  const { rules, exceptions, now = new Date() } = input;
  const today = lisbonNow(now).date;
  const first = firstDeliveryDate(rules, now);
  return Array.from({ length: rules.horizonDays + 1 }, (_, i) => {
    const date = addDays(today, i);
    const { closed, capacity } = dayPlan(date, rules, exceptions);
    const booked = input.booked[date] ?? 0;
    const reason = date < first ? "antecedencia" : closed ? "fechado" : booked >= capacity ? "cheio" : null;
    return { date, available: reason === null, reason, capacity, booked };
  });
}

/* Os dias que se podem escolher na loja: os disponíveis dentro das datas do menu ativo. Sem nenhum aí, ou sem menu, os da
   primeira semana, de segunda a domingo, que tenha algum; com pratos do menu (`weekly`) só contam as datas dele. */
export function openDays<D extends { date: string; available: boolean }>(days: D[], weekly: boolean, menu: { startsOn: string; endsOn: string } | null): D[] {
  const open = days.filter((d) => d.available);
  const inMenu = open.filter((d) => menu !== null && d.date >= menu.startsOn && d.date <= menu.endsOn);
  if (weekly || inMenu.length || !open.length) return inMenu;
  const sunday = addDays(open[0].date, 7 - weekday(open[0].date));
  return open.filter((d) => d.date <= sunday);
}

/* ---------- Agenda do admin ---------- */

export type DeliveryPlan = { rules: DeliveryRules; exceptions: DeliveryException[] };
export type DayState = "aberto" | "cheio" | "fechado" | "sem-entregas" | "prazo";
export const dayStateLabels: Record<DayState, string> = { aberto: "Aberto", cheio: "Cheio", fechado: "Fechado", "sem-entregas": "Sem entregas", prazo: "Prazo terminado" };

/* Estado de um dia qualquer, passado ou para lá do horizonte da loja. */
export function dayState(date: string, { rules, exceptions }: DeliveryPlan, booked: number, now = new Date()) {
  const { exception, closed, capacity } = dayPlan(date, rules, exceptions);
  const state: DayState = closed ? (exception ? "fechado" : "sem-entregas") : date < firstDeliveryDate(rules, now) ? "prazo" : booked >= capacity ? "cheio" : "aberto";
  return { state, closed, capacity, note: exception?.note ?? null, special: !!exception, usual: rules.weekdays.includes(weekday(date)) };
}

/* Um pedido que ainda conta com a entrega: nem cancelado nem já entregue. */
export const awaitsDelivery = (status: OrderStatus) => status !== "cancelado" && status !== "entregue";

/* Dias, de hoje em diante, que tinham entregas, deixam de ter e já têm pedidos à espera. */
export function daysLosingDelivery(before: DeliveryPlan, after: DeliveryPlan, orders: { deliveryDate: string; status: OrderStatus }[], today: string): string[] {
  const dates = new Set(orders.filter((o) => o.deliveryDate >= today && awaitsDelivery(o.status)).map((o) => o.deliveryDate));
  return [...dates].filter((date) => !dayPlan(date, before.rules, before.exceptions).closed && dayPlan(date, after.rules, after.exceptions).closed).sort();
}

const delivers = (date: string, { rules, exceptions }: DeliveryPlan) => dayPlan(date, rules, exceptions).capacity > 0;

/* Os dias de um intervalo em que há mesmo entregas. */
export function deliveryDates(from: string, to: string, plan: DeliveryPlan): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) if (delivers(date, plan)) dates.push(date);
  return dates;
}

/* ---------- Escolher a entrega (cozinha e compras) ---------- */

export type DeliverySummary = { date: string; orders: number; unconfirmed: number; waiting: number; meals: number; delivers: boolean }; // waiting: por entregar, confirmados ou não
const LIST_DATES = 6;
const LIST_DAYS = 60;

/* As próximas datas com entrega e os dias, de hoje em diante, que já têm pedidos, por ordem. `chosen` entra sempre, mesmo
   que já tenha passado. Os pedidos chegam sem os cancelados.
   Os por confirmar contam-se à parte e não entram em `orders` nem em `meals`. */
export function deliveryList(plan: DeliveryPlan | null, orders: { date: string; status: OrderStatus; meals: number }[], today: string, chosen?: string | null): DeliverySummary[] {
  const next = plan ? deliveryDates(today, addDays(today, LIST_DAYS), plan).slice(0, LIST_DATES) : [];
  const dates = new Set([...next, ...orders.map((o) => o.date).filter((date) => date >= today), ...(chosen ? [chosen] : [])]);
  const byDate = Map.groupBy(orders, (o) => o.date);
  return [...dates].sort().map((date) => {
    const list = byDate.get(date) ?? [];
    const confirmed = list.filter((o) => isConfirmed(o.status));
    return { date, orders: confirmed.length, unconfirmed: list.length - confirmed.length, waiting: list.filter((o) => awaitsDelivery(o.status)).length, meals: confirmed.reduce((sum, o) => sum + o.meals, 0), delivers: !!plan && delivers(date, plan) };
  });
}

/* A entrega que abre por omissão. Hoje só conta enquanto houver pedidos por entregar. */
export const nextDelivery = (list: DeliverySummary[], today: string) => list.find((d) => d.date > today || (d.date === today && d.waiting > 0))?.date ?? today;

/* O instante em que se deixa de aceitar encomendas para um dia. */
export function cutoffInstant(rules: DeliveryRules, date: string): Date {
  const cutoff = cutoffFor(rules, date);
  return lisbonInstant(cutoff.date, cutoff.time);
}

/* Quando fecha o prazo do último dia de entrega antes de `date`: é quando abre, por omissão, um menu que começa em `date`.
   Sem entregas nos 60 dias anteriores, conta a véspera. */
export function previousCutoff(plan: DeliveryPlan, date: string): Date {
  const eve = addDays(date, -1);
  return cutoffInstant(plan.rules, deliveryDates(addDays(date, -60), eve, plan).at(-1) ?? eve);
}

export type ExceptionRun = { from: string; to: string; closed: boolean; capacity: number | null; note: string | null };

/* Dias seguidos com a mesma regra contam como uma só linha. */
export function exceptionRuns(exceptions: DeliveryException[]): ExceptionRun[] {
  const runs: ExceptionRun[] = [];
  for (const { date, closed, capacity, note = null } of [...exceptions].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const last = runs.at(-1);
    if (last && addDays(last.to, 1) === date && last.closed === closed && last.capacity === capacity && last.note === note) last.to = date;
    else runs.push({ from: date, to: date, closed, capacity, note });
  }
  return runs;
}

/* 'Para receber na quinta, 14 de janeiro, encomenda-se até quarta, 13 de janeiro, às 18:00.' */
export function cutoffSentence(plan: DeliveryPlan, now: Date): string {
  const next = deliveryDays({ ...plan, booked: {}, now }).find((d) => d.available);
  if (!next) return "Com estas regras não há nenhum dia de entrega para escolher na loja.";
  const day = (date: string) => formatDate(date).replace("-feira", "");
  const cutoff = cutoffFor(plan.rules, next.date);
  return `Para receber ${weekday(next.date) > 5 ? "no" : "na"} ${day(next.date)}, encomenda-se até ${day(cutoff.date)}, às ${cutoff.time}.`;
}
