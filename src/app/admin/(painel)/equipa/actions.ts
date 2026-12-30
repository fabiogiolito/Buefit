"use server";

import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { setUserActive } from "@/db/team";
import { hashPassword, MIN_PASSWORD_LENGTH, verifyPassword } from "@/lib/password";
import { endOtherSessions, requireUser } from "@/server/auth";

const isId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0 && (id as number) < 2 ** 31;
const temporaryPassword = () => randomBytes(12).toString("base64url"); // 16 caracteres

export type CreateState = { ok?: { name: string; password: string }; errors?: { name?: string; email?: string }; values?: { name: string; email: string } };

/* A palavra-passe só existe nesta resposta: na base de dados fica o hash. */
export async function createUser(_state: CreateState, form: FormData): Promise<CreateState> {
  await requireUser();
  const name = String(form.get("name") ?? "").trim().slice(0, 120);
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const errors: CreateState["errors"] = {};
  if (!name) errors.name = "Falta o nome.";
  if (!/^\S+@\S+\.\S+$/.test(email)) errors.email = "Email inválido.";
  if (errors.name || errors.email) return { errors, values: { name, email } };
  const password = temporaryPassword();
  const [created] = await db.insert(users).values({ name, email, passwordHash: await hashPassword(password) }).onConflictDoNothing().returning({ id: users.id });
  if (!created) return { errors: { email: "Já existe uma conta com este email." }, values: { name, email } };
  refresh();
  return { ok: { name, password } };
}

export async function resetPassword(id: number): Promise<{ password: string } | { error: string }> {
  const me = await requireUser();
  if (!isId(id)) return { error: "Utilizador inválido." };
  if (id === me.id) return { error: "Para a tua conta, usa “Mudar a minha palavra-passe”." };
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  const [changed] = await db.update(users).set({ passwordHash }).where(eq(users.id, id)).returning({ id: users.id });
  if (!changed) return { error: "Utilizador inválido." };
  await db.delete(sessions).where(eq(sessions.userId, id));
  return { password };
}

export async function setActive(id: number, active: boolean): Promise<{ error?: string }> {
  const me = await requireUser();
  if (!isId(id) || typeof active !== "boolean") return { error: "Utilizador inválido." };
  if (await setUserActive(db, id, active) === "ultimo") return { error: "Tem de haver sempre um utilizador ativo." };
  if (id === me.id && !active) redirect("/admin/entrar");
  refresh();
  return {};
}

export type PasswordState = { ok?: boolean; errors?: { current?: string; next?: string; repeat?: string } };

export async function changePassword(_state: PasswordState, form: FormData): Promise<PasswordState> {
  const me = await requireUser();
  const [current, next, repeat] = ["current", "next", "repeat"].map((key) => String(form.get(key) ?? "").slice(0, 1000));
  if (next.length < MIN_PASSWORD_LENGTH || next.length > 200) return { errors: { next: `Usa entre ${MIN_PASSWORD_LENGTH} e 200 caracteres.` } };
  if (next !== repeat) return { errors: { repeat: "Não é igual à nova palavra-passe." } };
  const [user] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, me.id));
  if (current.length > 200 || !await verifyPassword(current, user.passwordHash)) return { errors: { current: "A palavra-passe atual não está certa." } };
  await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, me.id));
  await endOtherSessions(me.id);
  return { ok: true };
}
