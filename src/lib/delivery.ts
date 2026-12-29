import { addDays, lisbonNow, weekday } from "./dates.ts";

export type DeliveryRules = {
  weekdays: number[]; // 1 = segunda … 7 = domingo
  dailyCapacity: number;
  minDays: number;
  cutoffTime: string; // 'HH:MM'
  horizonDays: number;
};
export type DeliveryException = { date: string; closed: boolean; capacity: number | null };

export type DeliveryDay = {
  date: string;
  available: boolean;
  /* antecedencia: já não dá tempo · fechado: dia sem entregas · cheio: capacidade esgotada */
  reason: "antecedencia" | "fechado" | "cheio" | null;
  capacity: number;
  booked: number;
};

/* Primeiro dia que ainda se pode escolher. "Até às 18h do dia anterior" = minDays 1, cutoffTime 18:00. */
export function firstDeliveryDate(rules: DeliveryRules, now = new Date()): string {
  const { date, time } = lisbonNow(now);
  return addDays(date, rules.minDays + (time >= rules.cutoffTime.slice(0, 5) ? 1 : 0));
}

/* Todos os dias desde hoje até ao horizonte, com o motivo quando não estão disponíveis.
   booked = pedidos não arquivados por data. Uma exceção com closed = false abre o dia mesmo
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
    const exception = exceptions.find((e) => e.date === date);
    const closed = exception ? exception.closed : !rules.weekdays.includes(weekday(date));
    const capacity = closed ? 0 : (exception?.capacity ?? rules.dailyCapacity);
    const booked = input.booked[date] ?? 0;
    const reason = date < first ? "antecedencia" : closed ? "fechado" : booked >= capacity ? "cheio" : null;
    return { date, available: reason === null, reason, capacity, booked };
  });
}
