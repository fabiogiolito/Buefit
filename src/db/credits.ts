/* Créditos dos clientes. O saldo é a soma dos movimentos, no total e em cada origem, e nunca fica negativo.
   Só settleOrder() e addMovement() gravam movimentos. A sessão verifica-se em quem chama.
   Ordem dos bloqueios, sempre: lockCustomers(tx, "partilhado"), linha do pedido, linha do cliente. */
import { desc, eq, sql, type SQL } from "drizzle-orm";
import { isConfirmed, paymentAfter, settle, tradePart, type CreditChange, type CreditSource } from "../lib/credits.ts";
import type { OrderStatus } from "../lib/orders.ts";
import { lockCustomers } from "./customers.ts";
import type { Db, Tx } from "./index.ts";
import * as t from "./schema.ts";

type Source = Db | Tx;
type OrderRow = typeof t.orders.$inferSelect;
const { creditMovements: m } = t;

/* ---------- Ler ---------- */

export type Balance = { tradeCents: number; prepaidCents: number; totalCents: number };
const none: Balance = { tradeCents: 0, prepaidCents: 0, totalCents: 0 };

export async function balanceOf(db: Source, customerId: number): Promise<Balance> {
  const sum = (where: SQL) => sql<number>`coalesce(sum(${m.amountCents}) filter (where ${where}), 0)::float8`;
  const [row] = await db.select({ tradeCents: sum(sql`${m.source} = 'troca'`), prepaidCents: sum(sql`${m.source} = 'pago_antes'`), totalCents: sum(sql`true`) })
    .from(m).where(eq(m.customerId, customerId));
  return row;
}

/* O saldo do cliente de um pedido por aprovar que quer usar créditos; 0 nos outros. Para consultas de `orders` com joins. */
export const waitingBalance = sql<number>`case when ${t.orders.useCredits} and ${t.orders.status} in ('criado', 'recebido', 'arquivado')
  then (select coalesce(sum(b.amount_cents), 0)::float8 from credit_movements b where b.customer_id = ${t.orders.customerId}) else 0 end`;

/* Se algum cliente tem saldo. É tudo o que a loja pode saber sobre créditos. */
export async function anyCredits(db: Source): Promise<boolean> {
  const { rows } = await db.execute(sql`select 1 from credit_movements where customer_id is not null group by customer_id having sum(amount_cents) > 0 limit 1`);
  return rows.length > 0;
}

/* Do mais recente para o mais antigo. */
export const listMovements = (db: Source, customerId: number) =>
  db.select({
    id: m.id, at: m.createdAt, kind: m.kind, source: m.source, amountCents: m.amountCents, orderId: m.orderId, reference: t.orders.reference, note: m.note, by: t.users.name,
    methodId: m.paymentMethodId, method: t.paymentMethods.name, receivedOn: m.receivedOn,
  }).from(m).leftJoin(t.orders, eq(t.orders.id, m.orderId)).leftJoin(t.users, eq(t.users.id, m.userId)).leftJoin(t.paymentMethods, eq(t.paymentMethods.id, m.paymentMethodId))
    .where(eq(m.customerId, customerId)).orderBy(desc(m.id));
export type Movement = Awaited<ReturnType<typeof listMovements>>[number];

/* ---------- Num pedido ---------- */

/* Acerta os créditos de um pedido com o estado, a escolha e o total novos, e grava os movimentos da diferença.
   Parte do valor final, não de um incremento: repetir não desconta duas vezes. Quem chama já tem lockCustomers()
   e a linha do pedido bloqueada, e grava `columns` no mesmo update, senão as restrições de `orders` falham.
   Num pedido de um cliente apagado não há saldo a que ir nem a que devolver: os créditos só descem com o total. */
export async function settleOrder(tx: Tx, row: OrderRow, next: { status: OrderStatus; useCredits: boolean; totalCents: number }, draw: boolean, userId: number | null) {
  const { customerId } = row;
  const active = customerId === null || (next.useCredits && isConfirmed(next.status));
  let balance = none;
  if (draw && active && customerId !== null) {
    await tx.select({ id: t.customers.id }).from(t.customers).where(eq(t.customers.id, customerId)).for("update");
    balance = await balanceOf(tx, customerId);
  }
  const result = settle({ totalCents: next.totalCents, creditCents: row.creditCents, receivedCents: row.receivedCents }, { active, draw, balanceCents: balance.totalCents });
  const { creditCents } = result;
  const tradeCreditCents = tradePart(row, creditCents, balance.tradeCents);
  const back = [
    { source: "troca" as const, amountCents: row.tradeCreditCents - tradeCreditCents },
    { source: "pago_antes" as const, amountCents: row.creditCents - row.tradeCreditCents - (creditCents - tradeCreditCents) },
  ].filter((b) => b.amountCents);
  if (back.length) await tx.insert(m).values(back.map((b) => ({ ...b, kind: b.amountCents < 0 ? "desconto" as const : "devolucao" as const, customerId, orderId: row.id, userId })));
  return {
    columns: { creditCents, tradeCreditCents, ...paymentAfter(row, result, new Date()) },
    credits: { beforeCents: row.creditCents, afterCents: creditCents, dueCents: result.dueCents } satisfies CreditChange,
  };
}

/* Liga ou desliga os créditos. Ligar outra vez num pedido confirmado vai buscar o que ainda faltar ("Usar mais créditos").
   null se o pedido não existe ou é de um cliente apagado. */
export async function setUseCredits(tx: Tx, id: number, useCredits: boolean, userId: number | null): Promise<{ previousVersion: string; version: string; credits: CreditChange } | null> {
  await lockCustomers(tx, "partilhado");
  const [row] = await tx.select().from(t.orders).where(eq(t.orders.id, id)).for("update");
  if (!row || row.customerId === null) return null;
  const { columns, credits } = await settleOrder(tx, row, { status: row.status, useCredits, totalCents: row.totalCents }, useCredits, userId);
  const previousVersion = row.updatedAt.toISOString();
  if (useCredits === row.useCredits && credits.beforeCents === credits.afterCents) return { previousVersion, version: previousVersion, credits };
  const [after] = await tx.update(t.orders).set({ useCredits, ...columns }).where(eq(t.orders.id, id)).returning();
  return { previousVersion, version: after.updatedAt.toISOString(), credits };
}

/* ---------- Atribuir e retirar ---------- */

export type NewMovement = {
  customerId: number; kind: "atribuicao" | "retirada"; source: CreditSource; amountCents: number; // sempre positivo
  paid: { methodId: number; receivedOn: string } | null; // só nas atribuições pagas antes
  note: string | null; key: string; userId: number | null;
};
/* `other`: o primeiro envio com esta chave ficou gravado com outros valores. */
export type MovementResult = { ok: true } | { ok: false; reason: "missing" | "other" } | { ok: false; reason: "balance"; balance: Balance };

export async function addMovement(tx: Tx, input: NewMovement): Promise<MovementResult> {
  const { customerId, kind, source, paid, note, key, userId } = input;
  const amountCents = kind === "retirada" ? -input.amountCents : input.amountCents;
  await lockCustomers(tx, "partilhado");
  const [customer] = await tx.select().from(t.customers).where(eq(t.customers.id, customerId)).for("update");
  const saved = async (): Promise<MovementResult | null> => {
    const [row] = await tx.select().from(m).where(eq(m.key, key));
    if (!row) return null;
    const same = row.kind === kind && row.source === source && row.amountCents === amountCents && row.customerId === (customer?.mergedIntoId ?? customerId)
      && row.paymentMethodId === (paid?.methodId ?? null) && row.receivedOn === (paid?.receivedOn ?? null);
    return same ? { ok: true } : { ok: false, reason: "other" };
  };
  const repeated = await saved();
  if (repeated) return repeated;
  if (!customer || customer.mergedIntoId) return { ok: false, reason: "missing" };
  if (kind === "retirada") {
    const balance = await balanceOf(tx, customerId);
    if ((source === "troca" ? balance.tradeCents : balance.prepaidCents) < input.amountCents) return { ok: false, reason: "balance", balance };
  }
  const [row] = await tx.insert(m).values({ customerId, kind, source, amountCents, paymentMethodId: paid?.methodId, receivedOn: paid?.receivedOn, note, key, userId })
    .onConflictDoNothing({ target: m.key }).returning({ id: m.id });
  return row ? { ok: true } : (await saved())!; // a mesma chave, ao mesmo tempo, noutro cliente
}
