"use server";

import { between, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { db, type Tx } from "@/db";
import { clearReminder, markPaid, ordersLosingDelivery, readPlan, saveRoute, setDelivered, setDispatched, type AffectedDay, type Dispatched, type PreviousPayment } from "@/db/agenda";
import { deliveryExceptions, deliveryRules } from "@/db/schema";
import type { CreditChange } from "@/lib/credits";
import { addDays, isDate, lisbonNow } from "@/lib/dates";
import type { DeliveryPlan, DeliveryRules } from "@/lib/delivery";
import { statusLabels } from "@/lib/orders";
import { ActionError, attempt, conflict, readId, readInt, readList, readText, type Result } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { noticesLive, scheduleNotices } from "@/server/notices";
import { lockAvailability } from "@/server/delivery";

/* A disponibilidade e a contagem de pedidos por dia nunca estão em cache (ver src/server/delivery.ts):
   a loja lê-as em cada pedido, por isso aqui não há publish(). refresh() volta a ler a página aberta. */

/* ---------- Disponibilidade ---------- */

/* Com pedidos afetados e sem confirmação, nada fica gravado e vem a lista. */
export type AvailabilityResult = Result<{ affected: AffectedDay[] }>;

class NeedsConfirmation extends Error {
  affected: AffectedDay[];
  constructor(affected: AffectedDay[]) {
    super();
    this.affected = affected;
  }
}

/* Grava, compara com o que havia e desfaz tudo se faltar a confirmação. */
async function changeAvailability(confirmed: unknown, write: (tx: Tx, before: DeliveryPlan, today: string) => Promise<unknown>): Promise<AvailabilityResult> {
  try {
    await db.transaction(async (tx) => {
      await lockAvailability(tx);
      const today = lisbonNow().date;
      const before = await readPlan(tx, today);
      if (!before) throw new ActionError("Faltam as regras de entrega: corre npm run db:setup.");
      await write(tx, before, today);
      const affected = await ordersLosingDelivery(tx, before, (await readPlan(tx, today))!, today);
      if (affected.length && confirmed !== true) throw new NeedsConfirmation(affected);
    });
  } catch (error) {
    if (error instanceof NeedsConfirmation) return { ok: true, data: { affected: error.affected } };
    throw error;
  }
  refresh();
  return { ok: true, data: { affected: [] } };
}

const flat = (result: Result<AvailabilityResult>): AvailabilityResult => (result.ok ? result.data : result);
const rulesKey = (r: DeliveryRules) => JSON.stringify([r.weekdays, r.dailyCapacity, r.minDays, r.cutoffTime, r.horizonDays]);

export type RulesForm = { [K in keyof DeliveryRules]: DeliveryRules[K] extends number ? number | null : DeliveryRules[K] };

/* `previous` são as regras que o formulário leu: se já não forem essas, outra pessoa gravou entretanto. */
export async function saveRules(input: RulesForm, previous: DeliveryRules, confirmed: boolean): Promise<AvailabilityResult> {
  await requireUser();
  return flat(await attempt(() => {
    const weekdays = [...new Set(readList(input?.weekdays, 7).map((d) => readInt(d, "weekdays", "Dia da semana inválido.", 1, 7)))].sort();
    const dailyCapacity = readInt(input.dailyCapacity, "dailyCapacity", "Escreve um número de 1 a 1000.", 1, 1000);
    const minDays = readInt(input.minDays, "minDays", "Escreve um número de 0 a 30.", 0, 30);
    const { cutoffTime } = input;
    if (typeof cutoffTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(cutoffTime)) throw new ActionError("Escolhe a hora limite.", { cutoffTime: "Escolhe a hora limite." });
    const horizonDays = readInt(input.horizonDays, "horizonDays", `Escreve um número de ${minDays + 1} a 365, acima da antecedência.`, minDays + 1, 365);
    const rules: DeliveryRules = { weekdays, dailyCapacity, minDays, cutoffTime, horizonDays };
    return changeAvailability(confirmed, async (tx, before) => {
      if (!previous || rulesKey(before.rules) !== rulesKey(previous)) throw conflict();
      await tx.update(deliveryRules).set(rules);
    });
  }));
}

export type SpecialDays = { from: string; to: string; closed: boolean; capacity: number | null; note: string };

const MAX_DAYS = 366;

function readRange(input: { from: unknown; to: unknown }, today: string) {
  const { from, to } = input ?? {};
  if (typeof from !== "string" || !isDate(from)) throw new ActionError("Escolhe a data.", { from: "Escolhe a data." });
  if (from < today) throw new ActionError("Este dia já passou.", { from: "Este dia já passou." });
  if (typeof to !== "string" || !isDate(to) || to < from) throw new ActionError("O último dia não pode ser antes do primeiro.", { to: "O último dia não pode ser antes do primeiro." });
  if (to >= addDays(from, MAX_DAYS)) throw new ActionError(`Máximo de ${MAX_DAYS} dias de cada vez.`, { to: `Máximo de ${MAX_DAYS} dias de cada vez.` });
  return { from, to };
}

/* Uma linha por dia; substitui as regras especiais que já houver nestes dias. */
export async function saveSpecialDays(input: SpecialDays, confirmed: boolean): Promise<AvailabilityResult> {
  await requireUser();
  return flat(await attempt(async () => {
    const { from, to } = readRange(input, lisbonNow().date);
    const closed = input.closed === true;
    if (!closed && from !== to) throw new ActionError("A capacidade muda-se um dia de cada vez.");
    const capacity = closed ? null : readInt(input.capacity, "capacity", "Escreve um número de 1 a 1000.", 1, 1000);
    const note = closed && String(input.note ?? "").trim() ? readText(input.note, "note", "Motivo inválido.", 80) : null;
    const rows: (typeof deliveryExceptions.$inferInsert)[] = [];
    for (let date = from; date <= to; date = addDays(date, 1)) rows.push({ date, closed, capacity, note });
    return changeAvailability(confirmed, (tx) => tx.insert(deliveryExceptions).values(rows)
      .onConflictDoUpdate({ target: deliveryExceptions.date, set: { closed: sql`excluded.closed`, capacity: sql`excluded.capacity`, note: sql`excluded.note` } }));
  }));
}

/* Os dias voltam às regras gerais. */
export async function removeSpecialDays(input: { from: string; to: string }, confirmed: boolean): Promise<AvailabilityResult> {
  await requireUser();
  return flat(await attempt(async () => {
    const { from, to } = input ?? {};
    if (typeof from !== "string" || typeof to !== "string" || !isDate(from) || !isDate(to)) throw new ActionError("Data inválida.");
    // Uma linha pode juntar vários intervalos, por isso aqui não há máximo de dias.
    return changeAvailability(confirmed, (tx) => tx.delete(deliveryExceptions).where(between(deliveryExceptions.date, from, to)));
  }));
}

/* ---------- Entregas do dia ---------- */

export async function saveOrder(date: string, ids: number[]): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    if (typeof date !== "string" || !isDate(date)) throw new ActionError("Data inválida.");
    await saveRoute(db, date, readList(ids, 1000).map(readId));
    refresh();
    return undefined;
  });
}

export async function changeDelivered(id: number, delivered: boolean): Promise<Result<CreditChange | undefined>> {
  const user = await requireUser();
  return attempt(async () => {
    const result = await setDelivered(db, readId(id), delivered === true, user.id);
    refresh();
    if (!result.ok) throw new ActionError(result.current ? `Este pedido está agora como “${statusLabels[result.current]}”. Nada foi mudado.` : "Este pedido já não existe.");
    return result.credits;
  });
}

/* Uma entrega ou a rota toda. Desfazer é a mesma função com `on` a false e os ids que ela devolveu. */
export async function changeDispatched(ids: number[], date: string, on: boolean): Promise<Result<Dispatched>> {
  await requireUser();
  return attempt(async () => {
    if (typeof date !== "string" || !isDate(date)) throw new ActionError("Data inválida.");
    const result = await setDispatched(db, readList(ids, 1000).map(readId), date, on === true);
    if (result.notices) scheduleNotices();
    refresh();
    if (!result.ids.length) throw new ActionError("Nada foi mudado: a entrega já não está à espera disto. Só se marca no próprio dia.");
    return { ...result, notices: noticesLive() ? result.notices : 0 };
  });
}

/* Para desfazer usa-se setPayment(), dos pedidos. */
export async function collect(id: number, methodId: number | null): Promise<Result<PreviousPayment | null>> {
  await requireUser();
  return attempt(async () => {
    const result = await markPaid(db, readId(id), methodId === null ? null : readId(methodId));
    refresh();
    if (!result.ok) throw new ActionError(result.reason === "metodo" ? "Escolhe um método de pagamento ativo." : "Este pedido já não está na rota. Nada foi mudado.");
    return result.previous;
  });
}

export async function forgetReminder(id: number): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    await clearReminder(db, readId(id));
    refresh();
    return undefined;
  });
}
