import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt, ne, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { loginAttempts, sessions, users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";

const COOKIE = "buefit_sessao";
const SESSION_DAYS = 30;

/* Falhas nos últimos 15 minutos. O limite só por email é alto para que um estranho
   não consiga facilmente trancar a conta de alguém da equipa. */
const WINDOW_MINUTES = 15;
const LIMITS = { emailAndIp: 5, ip: 20, email: 50 };

const sha256 = (token: string) => createHash("sha256").update(token).digest("hex");

/* Utilizador da sessão atual, ou null. Uma só leitura por pedido. */
export const getUser = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [user] = await db.select({ id: users.id, name: users.name, email: users.email }).from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, sql`now()`), eq(users.active, true)));
  return user ?? null;
});

/* Primeira linha de TODAS as páginas, server actions e route handlers do admin.
   O layout não chega: não volta a correr em cada navegação nem protege as actions. */
export async function requireUser() {
  return (await getUser()) ?? redirect("/admin/entrar");
}

export type LoginResult = "ok" | "invalido" | "bloqueado";

export async function signIn(emailInput: string, password: string): Promise<LoginResult> {
  const email = emailInput.trim().toLowerCase().slice(0, 254);
  // Na Vercel este cabeçalho é escrito pela plataforma, o visitante não o consegue falsificar.
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "local";

  /* A tentativa regista-se antes de verificar a palavra-passe, para pedidos em paralelo também contarem. */
  await db.delete(loginAttempts).where(lt(loginAttempts.createdAt, sql`now() - interval '1 day'`));
  await db.insert(loginAttempts).values({ email, ip });
  const [failures] = await db.select({
    emailAndIp: sql<number>`count(*) filter (where ${loginAttempts.email} = ${email} and ${loginAttempts.ip} = ${ip})::int`,
    ip: sql<number>`count(*) filter (where ${loginAttempts.ip} = ${ip})::int`,
    email: sql<number>`count(*) filter (where ${loginAttempts.email} = ${email})::int`,
  }).from(loginAttempts).where(gt(loginAttempts.createdAt, sql`now() - make_interval(mins => ${WINDOW_MINUTES})`));
  if (failures.emailAndIp > LIMITS.emailAndIp || failures.ip > LIMITS.ip || failures.email > LIMITS.email) return "bloqueado";

  const [user] = await db.select().from(users).where(and(eq(users.email, email), eq(users.active, true)));
  if (!user) {
    await hashPassword(password); // mesmo tempo de resposta, para não revelar que emails existem
    return "invalido";
  }
  if (!(await verifyPassword(password, user.passwordHash))) return "invalido";

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 864e5);
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({ tokenHash: sha256(token), userId: user.id, expiresAt });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await db.delete(loginAttempts).where(and(eq(loginAttempts.email, email), eq(loginAttempts.ip, ip)));
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: expiresAt });
  return "ok";
}

/* Ao mudar a própria palavra-passe: termina as outras sessões e mantém a atual. */
export async function endOtherSessions(userId: number) {
  const token = (await cookies()).get(COOKIE)?.value ?? "";
  await db.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, sha256(token))));
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  jar.delete(COOKIE);
}
