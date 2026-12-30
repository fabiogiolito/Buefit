/* Entrada dos clientes na loja: códigos enviados por WhatsApp, códigos de cliente e sessões. Não envia mensagens nem mexe em cookies.
   Na base de dados só ficam hashes: nem os códigos, nem o `challenge`, nem o token da sessão. */
import { randomBytes, randomInt } from "node:crypto";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { lockSeconds } from "../lib/lockout.ts";
import { customerCodeHash, parseCustomerCode, randomCustomerCode, sha256 } from "./codes.ts";
import { findOrCreateCustomer, lockCustomers } from "./customers.ts";
import type { Db, Tx } from "./index.ts";
import * as t from "./schema.ts";

const { codeFailures: failures, customers, customerSessions: sessions, loginCodes: codes } = t;

/* O limite por IP é mais alto porque os operadores móveis partilham o mesmo IP por muitos clientes. */
const LIMITS = { phoneHour: 3, phoneDay: 6, ipHour: 20 };
const MAX_ATTEMPTS = 5;
export const SESSION_DAYS = 365;

const newExpiry = () => new Date(Date.now() + SESSION_DAYS * 864e5);
const lastDay = sql`now() - interval '1 day'`;
const sameVersion = { updatedAt: sql`${customers.updatedAt}` };

/* ---------- Códigos ---------- */

/* Reserva um código se couber nos limites; null = limite atingido, e o pedido recusado não conta. Envia-se depois, fora da transação. */
export async function reserveCode(db: Db, phone: string, ip: string, dailyCodes: number): Promise<{ id: number; code: string; challenge: string } | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('buefit:codigos'))`);
    await tx.delete(codes).where(lt(codes.createdAt, lastDay));
    const hour = sql`${codes.createdAt} > now() - interval '1 hour'`;
    const [used] = await tx.select({
      phoneHour: sql<number>`(count(*) filter (where ${codes.phone} = ${phone} and ${hour}))::int`,
      phoneDay: sql<number>`(count(*) filter (where ${codes.phone} = ${phone}))::int`,
      ipHour: sql<number>`(count(*) filter (where ${codes.ip} = ${ip} and ${hour}))::int`,
      all: sql<number>`count(*)::int`,
    }).from(codes);
    if (used.phoneHour >= LIMITS.phoneHour || used.phoneDay >= LIMITS.phoneDay || used.ipHour >= LIMITS.ipHour || used.all >= dailyCodes) return null;

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const challenge = randomBytes(32).toString("base64url");
    const [{ id }] = await tx.insert(codes).values({ phone, ip, challengeHash: sha256(challenge), codeHash: sha256(challenge + code) }).returning({ id: codes.id });
    return { id, code, challenge };
  });
}

/* O envio falhou. A linha continua a contar para os limites. */
export async function failCode(db: Db, id: number, error: string) {
  await db.update(codes).set({ error }).where(eq(codes.id, id));
}

export type NewSession = { ok: true; token: string; expiresAt: Date };

/* Abre a sessão de quem provou quem é. */
async function openSession(tx: Tx, customerId: number, phone: string): Promise<NewSession> {
  // Entrar não é editar a ficha: `updatedAt` fica igual, para não dar conflito a quem a tem aberta no admin.
  await tx.update(customers).set({ lastLoginAt: sql`now()`, ...sameVersion }).where(eq(customers.id, customerId));
  const [token, expiresAt] = [randomBytes(32).toString("base64url"), newExpiry()];
  await tx.delete(sessions).where(lt(sessions.expiresAt, sql`now()`));
  await tx.insert(sessions).values({ tokenHash: sha256(token), customerId, phone, expiresAt });
  return { ok: true, token, expiresAt };
}

export type CodeResult = NewSession | { ok: false; reason: "errado" | "expirado" };

/* Troca um código certo por uma sessão. Um código errado devolve-se sem lançar erro, para a tentativa ficar gravada. */
export async function useCode(tx: Tx, challenge: string, code: string): Promise<CodeResult> {
  await lockCustomers(tx, "partilhado"); // antes de qualquer linha, pela ordem de quem junta ou apaga clientes
  const [row] = await tx.update(codes).set({ attempts: sql`${codes.attempts} + 1` })
    .where(and(eq(codes.challengeHash, sha256(challenge)), isNull(codes.usedAt), lt(codes.attempts, MAX_ATTEMPTS), gt(codes.createdAt, sql`now() - interval '10 minutes'`)))
    .returning();
  if (!row) return { ok: false, reason: "expirado" };
  if (row.codeHash !== sha256(challenge + code)) return { ok: false, reason: "errado" };

  await tx.update(codes).set({ usedAt: sql`now()` }).where(eq(codes.id, row.id));
  const customer = await findOrCreateCustomer(tx, row.phone, { name: null, zoneId: null, address: "" });
  return openSession(tx, customer.id, row.phone);
}

/* O resumo das últimas 24 horas, para a página Loja. */
export async function codeSummary(db: Db | Tx) {
  const recent = gt(codes.createdAt, lastDay);
  const [totals] = await db.select({ asked: sql<number>`count(*)::int`, failed: sql<number>`count(${codes.error})::int` }).from(codes).where(recent);
  const [last] = await db.select({ error: codes.error }).from(codes).where(and(recent, sql`${codes.error} is not null`)).orderBy(sql`${codes.id} desc`).limit(1);
  return { ...totals, lastError: last?.error ?? null };
}

/* ---------- Código de cliente ---------- */

/* Cria o código que a equipa envia, ou anula o que existe com `create = false`. Trocar ou anular termina as sessões do cliente.
   O código só existe na resposta. null = já não é como o ecrã mostrava: o cliente desapareceu ou alguém mexeu no código. */
export async function setCustomerCode(tx: Tx, customerId: number, had: boolean, create: boolean): Promise<{ code: string; name: string | null; phone: string } | null> {
  await lockCustomers(tx, "partilhado");
  const [row] = await tx.select().from(customers).where(eq(customers.id, customerId)).for("update");
  if (!row || row.mergedIntoId || (row.accessCodeHash !== null) !== had) return null;
  const code = create ? randomCustomerCode() : "";
  await tx.update(customers).set({ accessCodeHash: create ? customerCodeHash(code) : null, accessCodeAt: create ? new Date() : null, ...sameVersion }).where(eq(customers.id, customerId));
  if (had) await endSessions(tx, customerId);
  return { code, name: row.name, phone: row.phone };
}

export type CustomerCodeResult = NewSession | { ok: false; reason: "errado" | "bloqueado"; waitSeconds: number };

/* Troca um código de cliente por uma sessão. Os erros contam por IP e em Postgres, para valerem em todas as instâncias, e um de
   cada vez: envios simultâneos não escapam à contagem. Durante o bloqueio nem se olha para o código, e tentar não o prolonga.
   ponytail: um só fecho para toda a loja, como nos códigos por WhatsApp; se houver fila, passar a um por IP. */
export async function redeemCustomerCode(tx: Tx, input: string, ip: string, now = new Date()): Promise<CustomerCodeResult> {
  await lockCustomers(tx, "partilhado");
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('buefit:codigo-cliente'))`);
  await tx.delete(failures).where(lt(failures.blockedUntil, new Date(now.getTime() - 864e5)));
  const [before] = await tx.select().from(failures).where(eq(failures.ip, ip));
  const left = before ? Math.ceil((before.blockedUntil.getTime() - now.getTime()) / 1000) : 0;
  if (left > 0) return { ok: false, reason: "bloqueado", waitSeconds: left };

  const code = parseCustomerCode(input);
  const [customer] = code ? await tx.select({ id: customers.id, phone: customers.phone }).from(customers).where(eq(customers.accessCodeHash, sha256(code))) : [];
  if (customer) {
    await tx.delete(failures).where(eq(failures.ip, ip));
    return openSession(tx, customer.id, customer.phone);
  }
  const total = (before?.failures ?? 0) + 1;
  const waitSeconds = lockSeconds(total);
  const values = { failures: total, blockedUntil: new Date(now.getTime() + waitSeconds * 1000) };
  await tx.insert(failures).values({ ip, ...values }).onConflictDoUpdate({ target: failures.ip, set: values });
  return { ok: false, reason: "errado", waitSeconds };
}

/* ---------- Sessões ---------- */

const valid = (token: string) => and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, sql`now()`));

/* `phone` é o número desta sessão, que pode não ser o principal da ficha. Nunca devolve as notas da equipa. */
export async function customerBySession(db: Db | Tx, token: string) {
  const [row] = await db.select({ id: customers.id, publicId: customers.publicId, name: customers.name, phone: sessions.phone, address: customers.lastAddress, zoneId: customers.lastZoneId,
    companyName: customers.companyName, discountPercent: customers.discountPercent })
    .from(sessions).innerJoin(customers, eq(customers.id, sessions.customerId)).where(valid(token));
  return row ?? null;
}

/* Mais um ano. null se a sessão já não existe. */
export async function renewSession(db: Db | Tx, token: string): Promise<Date | null> {
  const [row] = await db.update(sessions).set({ expiresAt: newExpiry() }).where(valid(token)).returning({ expiresAt: sessions.expiresAt });
  return row?.expiresAt ?? null;
}

export async function endSession(db: Db | Tx, token: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

export async function endSessions(db: Db | Tx, customerId: number) {
  await db.delete(sessions).where(eq(sessions.customerId, customerId));
}
