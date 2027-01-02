/* Avisos automáticos por WhatsApp: a fila, os estados que a Meta devolve e quem respondeu ou pediu para parar.
   Não envia nada: isso é de src/server/notices.ts. Recebe `db` ou `tx`; a sessão verifica-se em quem chama.
   Ordem dos bloqueios: o pedido e depois o aviso. claimNotice() bloqueia o aviso e lê o pedido sem o bloquear. */
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { lisbonNow } from "../lib/dates.ts";
import {
  CLAIM_MS, isUncertain, noticeApplies, noticeBlock, noticeKey, noticeParams, noticeState, noticeTemplates, renderNotice, UNCERTAIN, type NoticeKind, type Reply,
} from "../lib/notices.ts";
import { normalizePhone } from "../lib/phone.ts";
import { readSettings } from "./catalog.ts";
import type { Db, Tx } from "./index.ts";
import * as t from "./schema.ts";

type Source = Db | Tx;
type OrderRow = typeof t.orders.$inferSelect;
const { orderNotices: notices, orders, whatsappContacts: contacts } = t;

export const NOTICE_DELAY_MS = 30_000;
const EXPIRES_MS = 12 * 36e5;
const REPLY_EVERY_MS = 10 * 6e4;
const ago = (now: Date, ms: number) => new Date(now.getTime() - ms);

async function readContact(db: Source, phone: string | null) {
  return phone ? (await db.select().from(contacts).where(eq(contacts.address, phone)))[0] : undefined;
}
export const isStopped = async (db: Source, phone: string | null) => !!(await readContact(db, phone))?.stoppedAt;

/* ---------- Fila ---------- */

/* O único sítio onde nasce um aviso, na transação que muda o pedido. `order` é a linha já mudada.
   Repetir dentro da espera recomeça a contagem; depois de tentado, não faz nada. Devolve se há aviso por sair. */
export async function queueNotice(tx: Tx, order: OrderRow, kind: NoticeKind, now = new Date()): Promise<boolean> {
  if (!noticeApplies(kind, order, lisbonNow(now).date)) return false;
  if (!(await readSettings(tx)).notices[noticeTemplates[kind].setting]) return false;
  if (noticeBlock({ ...order, stopped: await isStopped(tx, order.customerPhone) })) return false;
  const sendAfter = new Date(now.getTime() + NOTICE_DELAY_MS);
  const rows = await tx.insert(notices).values({ orderId: order.id, kind, key: noticeKey(kind, order), sendAfter })
    .onConflictDoUpdate({ target: notices.key, set: { sendAfter }, setWhere: eq(notices.status, "por_enviar") }).returning({ id: notices.id });
  return rows.length > 0;
}

export type ClaimedNotice = { id: number; attempt: number; kind: NoticeKind; phone: string; params: string[]; token: string };

/* Tira um aviso vencido da fila. "tratado": já não era para enviar, e pode haver mais. null: não há mais nenhum.
   Fica logo como falhado, sem resposta: se o servidor cair a meio do envio, nunca se repete sozinho. */
export async function claimNotice(db: Source, now = new Date()): Promise<ClaimedNotice | "tratado" | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(notices).where(and(eq(notices.status, "por_enviar"), lte(notices.sendAfter, now)))
      .orderBy(asc(notices.sendAfter), asc(notices.id)).limit(1).for("update", { skipLocked: true });
    if (!row) return null;
    const { id, kind } = row;
    const [order] = await tx.select().from(orders).where(eq(orders.id, row.orderId));
    const settings = await readSettings(tx);
    const phone = order?.customerPhone;
    if (!order || !phone || row.key !== noticeKey(kind, order) || !settings.notices[noticeTemplates[kind].setting]
      || !noticeApplies(kind, order, lisbonNow(now).date) || noticeBlock({ ...order, stopped: await isStopped(tx, phone) })) {
      await tx.delete(notices).where(eq(notices.id, id));
      return "tratado";
    }
    const teamPhone = normalizePhone(settings.contacts.whatsapp);
    const refused = kind === "confirmado" && row.sendAfter < ago(now, EXPIRES_MS) ? "expirou" : teamPhone ? null : "sem_telemovel";
    if (refused || !teamPhone) {
      await tx.update(notices).set({ status: "falhou", error: refused }).where(eq(notices.id, id));
      return "tratado";
    }
    const attempt = row.attempts + 1;
    await tx.update(notices).set({ status: "falhou", error: "sem_resposta", claimedAt: now, attempts: attempt }).where(eq(notices.id, id));
    return { id, attempt, kind, phone, params: noticeParams(kind, order, teamPhone), token: order.token };
  });
}

export type SendResult = "enviado" | "simulado" | { error: string };

/* Só se a tentativa for a mesma e o webhook ainda não tiver dito mais. */
export async function finishNotice(db: Source, id: number, attempt: number, result: SendResult, now = new Date()) {
  await db.update(notices).set(typeof result === "object" ? { error: result.error } : { status: result, error: null, sentAt: result === "enviado" ? now : null })
    .where(and(eq(notices.id, id), eq(notices.attempts, attempt), eq(notices.status, "falhou"), eq(notices.error, "sem_resposta")));
}

/* O que a Meta diz de uma tentativa. As notificações chegam repetidas e fora de ordem. */
export async function applyStatus(db: Source, id: number, attempt: number, status: string, at: Date, error: string | null) {
  const mine = eq(notices.id, id);
  if (status === "delivered" || status === "read") {
    await db.update(notices).set({ status: "entregue", deliveredAt: at, sentAt: sql`coalesce(${notices.sentAt}, ${at.toISOString()}::timestamptz)`, error: null }).where(and(mine, ne(notices.status, "entregue")));
  } else if (status === "sent") {
    const uncertain = and(eq(notices.status, "falhou"), or(inArray(notices.error, UNCERTAIN), sql`${notices.error} ~ '^5[0-9]{2}$'`));
    await db.update(notices).set({ status: "enviado", sentAt: at, error: null }).where(and(mine, or(eq(notices.status, "por_enviar"), uncertain)));
  } else if (status === "failed") {
    // Por enviar é uma tentativa nova já pedida: a falha da anterior não a trava.
    await db.update(notices).set({ status: "falhou", error }).where(and(mine, eq(notices.attempts, attempt), inArray(notices.status, ["enviado", "falhou"])));
  }
}

/* Volta a pôr na fila um aviso que falhou. false = já não estava falhado, ou a tentativa ainda decorre. */
export async function retryNotice(db: Source, id: number, now = new Date()): Promise<boolean> {
  const rows = await db.update(notices).set({ status: "por_enviar", sendAfter: now, error: null })
    .where(and(eq(notices.id, id), eq(notices.status, "falhou"), or(isNull(notices.claimedAt), inArray(notices.error, ["expirou", "sem_telemovel"]), lt(notices.claimedAt, ago(now, CLAIM_MS)))))
    .returning({ id: notices.id });
  return rows.length > 0;
}

/* ---------- Ler ---------- */

/* O aviso da entrega atual: o "a caminho" de um dia que mudou já não conta. */
const currentKey = sql`${notices.key} in ('confirmado:' || ${orders.id}, 'a_caminho:' || ${orders.id} || ':' || ${orders.deliveryDate})`;

/* Só num `where`: numa coluna de um select o Drizzle tira o nome da tabela, e `id` passava a ser o do aviso.
   Pedidos por entregar, de hoje em diante, com um aviso que falhou. Uma tentativa a decorrer não conta. */
export const failedNotice = (today: string): SQL => and(gte(orders.deliveryDate, today), notInArray(orders.status, ["entregue", "cancelado"]), sql`exists (
  select 1 from ${notices} where ${notices.orderId} = ${orders.id} and ${currentKey} and ${notices.status} = 'falhou'
    and not (${notices.error} = 'sem_resposta' and ${notices.claimedAt} > now() - interval '1 minute'))`)!;

/* Para o cartão "Avisos ao cliente". `block` é o motivo de não receber; `on` diz que avisos estão ligados. */
export async function orderNotices(db: Source, order: OrderRow, now = new Date()) {
  const rows = await db.select().from(notices).where(eq(notices.orderId, order.id)).orderBy(asc(notices.id));
  const { notices: on, contacts: { whatsapp } } = await readSettings(db);
  const contact = await readContact(db, order.customerPhone);
  const block = noticeBlock({ ...order, stopped: !!contact?.stoppedAt });
  const today = lisbonNow(now).date;
  const teamPhone = normalizePhone(whatsapp) ?? "";
  return {
    on, block, repliedAt: contact?.lastMessageAt ?? null,
    list: rows.map((n) => ({
      id: n.id, kind: n.kind, state: noticeState(n, now), error: n.error, uncertain: isUncertain(n.error), at: n.deliveredAt ?? n.sentAt ?? n.claimedAt,
      canRetry: !block && on[noticeTemplates[n.kind].setting] && n.key === noticeKey(n.kind, order) && noticeApplies(n.kind, order, today),
      text: n.status === "simulado" ? renderNotice(n.kind, noticeParams(n.kind, order, teamPhone)) : null,
    })),
  };
}
export type OrderNotices = Awaited<ReturnType<typeof orderNotices>>;

/* O "a caminho" de cada pedido de um dia, e se marcá-lo agora avisa o cliente. */
export async function dispatchNotices(db: Source, rows: Pick<OrderRow, "id" | "deliveryDate" | "customerId" | "customerPhone" | "noticesConsent" | "idempotencyKey" | "phoneVerified">[], now = new Date()) {
  const phones = rows.flatMap((o) => o.customerPhone ?? []);
  const found = rows.length ? await db.select().from(notices).where(inArray(notices.key, rows.map((o) => noticeKey("a_caminho", o)))) : [];
  const stopped = phones.length ? (await db.select({ address: contacts.address }).from(contacts).where(and(inArray(contacts.address, phones), isNotNull(contacts.stoppedAt)))).map((c) => c.address) : [];
  const { onTheWay } = (await readSettings(db)).notices;
  return new Map(rows.map((o) => {
    const notice = found.find((n) => n.orderId === o.id);
    const state = notice ? noticeState(notice, now) : null;
    return [o.id, { state, error: notice?.error ?? null, willNotify: onTheWay && (!state || state === "por_enviar") && !noticeBlock({ ...o, stopped: stopped.includes(o.customerPhone ?? "") }) }];
  }));
}

/* Destes pedidos, a quantos o aviso já saiu, ou pode ter saído. */
export async function countNotified(tx: Tx, rows: Pick<OrderRow, "id" | "deliveryDate">[], now = new Date(), kind: NoticeKind = "a_caminho"): Promise<number> {
  const found = rows.length ? await tx.select().from(notices).where(inArray(notices.key, rows.map((o) => noticeKey(kind, o)))) : [];
  return found.filter((n) => n.status === "enviado" || n.status === "entregue" || noticeState(n, now) === "a_enviar" || (n.status === "falhou" && isUncertain(n.error))).length;
}

/* ---------- Quem respondeu ou parou ---------- */

const cleanContacts = (db: Source, now: Date) =>
  db.delete(contacts).where(and(isNull(contacts.stoppedAt), or(isNull(contacts.lastMessageAt), lt(contacts.lastMessageAt, ago(now, 30 * 864e5)))));

export async function customerNotices(db: Source, phones: string[]) {
  const rows = await db.select().from(contacts).where(inArray(contacts.address, phones));
  const latest = (dates: (Date | null)[]) => dates.reduce((a, b) => (a && b ? (a > b ? a : b) : a ?? b), null);
  return { stopped: rows.some((c) => c.stoppedAt), repliedAt: latest(rows.map((c) => c.lastMessageAt)) };
}

/* A equipa para ou retoma os avisos de um cliente, em todos os números dele. */
export async function setStopped(tx: Tx, customerId: number, stopped: boolean, now = new Date()): Promise<boolean> {
  const phones = (await tx.select({ phone: t.customers.phone }).from(t.customers)
    .where(or(and(eq(t.customers.id, customerId), isNull(t.customers.mergedIntoId)), eq(t.customers.mergedIntoId, customerId)))).map((c) => c.phone);
  if (!phones.length) return false;
  if (stopped) await tx.insert(contacts).values(phones.map((address) => ({ address, stoppedAt: now }))).onConflictDoUpdate({ target: contacts.address, set: { stoppedAt: now }, setWhere: isNull(contacts.stoppedAt) });
  else await tx.update(contacts).set({ stoppedAt: null }).where(inArray(contacts.address, phones));
  await cleanContacts(tx, now);
  return true;
}

/* Uma mensagem recebida. Devolve a resposta automática a dar, ou null; uma repetição da Meta nunca responde duas vezes.
   `shared`: chegou ao número da equipa, que a lê na app, e só contam PARAR e VOLTAR.
   ponytail: o número é o que a Meta envia, que em alguns países (Brasil, México) difere do marcado; aí a equipa para os avisos no perfil. */
export async function recordMessage(tx: Tx, { address, command, at, shared }: { address: string; command: "parar" | "voltar" | null; at: Date; shared: boolean }, now = new Date()): Promise<Reply | null> {
  const known = address.startsWith("+"); // sem o número não há como saber que avisos parar
  if (shared && !(command && known)) return null;
  const [fresh] = await tx.insert(contacts).values({ address, lastMessageAt: at })
    .onConflictDoUpdate({ target: contacts.address, set: { lastMessageAt: at }, setWhere: or(isNull(contacts.lastMessageAt), lte(contacts.lastMessageAt, at)) }).returning();
  if (!fresh) return null; // mais antiga do que a última
  const canReply = at > ago(now, 864e5); // depois de 24 horas a Meta já não aceita respostas
  let reply: Reply | null = null;
  if (command && known) {
    const changed = await tx.update(contacts).set({ stoppedAt: command === "parar" ? at : null })
      .where(and(eq(contacts.address, address), command === "parar" ? isNull(contacts.stoppedAt) : isNotNull(contacts.stoppedAt))).returning({ address: contacts.address });
    if (changed.length && canReply) reply = command;
  } else if (canReply) {
    const mine = await tx.update(contacts).set({ repliedAt: now })
      .where(and(eq(contacts.address, address), or(isNull(contacts.repliedAt), and(lte(contacts.repliedAt, ago(now, REPLY_EVERY_MS)), lt(contacts.repliedAt, at))))).returning({ address: contacts.address });
    if (mine.length) reply = "outra";
  }
  await cleanContacts(tx, now);
  return reply;
}
