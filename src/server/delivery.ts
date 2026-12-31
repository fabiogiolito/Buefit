import "server-only";
import { and, count, gte, ne, sql } from "drizzle-orm";
import { db, type Db, type Tx } from "@/db";
import { deliveryExceptions, deliveryRules, orders } from "@/db/schema";
import { lisbonNow } from "@/lib/dates";
import { deliveryDays } from "@/lib/delivery";

/* Dias de entrega desde hoje até ao horizonte. Sem cache: a capacidade muda a cada pedido.
   Ao criar um pedido, chamar lockDeliveryDate(tx, data) e só depois getDeliveryDays(tx), na mesma transação. */
export async function getDeliveryDays(source: Db | Tx = db) {
  // clock_timestamp() e não now(): numa transação, now() é a hora em que ela começou, antes de esperar pelo bloqueio.
  // A hora vem da base de dados: o Next não deixa ler o relógio antes de haver uma leitura dinâmica.
  const [row] = await source.select({ rules: deliveryRules, now: sql<string>`clock_timestamp()` }).from(deliveryRules);
  if (!row) return [];
  const now = new Date(row.now);
  const today = lisbonNow(now).date;
  const exceptions = await source.select().from(deliveryExceptions).where(gte(deliveryExceptions.date, today));
  const booked = await source.select({ date: orders.deliveryDate, total: count() }).from(orders)
    .where(and(gte(orders.deliveryDate, today), ne(orders.status, "cancelado"))).groupBy(orders.deliveryDate);
  return deliveryDays({ rules: row.rules, now, exceptions, booked: Object.fromEntries(booked.map((b) => [b.date, b.total])) });
}

/* Dois pedidos simultâneos para o mesmo dia passam um de cada vez, para não ultrapassar a capacidade.
   Partilham também o bloqueio de lockAvailability(): nenhum pedido entra a meio de uma mudança das regras. */
export async function lockDeliveryDate(tx: Tx, date: string) {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('buefit:entregas'))`);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`buefit:entrega:${date}`}))`);
}

/* Ao mudar regras ou dias especiais: espera pelos pedidos que estão a ser gravados, de qualquer dia, e segura os seguintes. */
export async function lockAvailability(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('buefit:entregas'))`);
}
