"use server";

import { redirect } from "next/navigation";
import { signIn, signOut } from "@/server/auth";

export type LoginState = { email: string; error: string } | null;

export async function login(_state: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "");
  const password = String(form.get("password") ?? "");
  // 200 chega para qualquer frase-passe e evita gastar tempo com textos enormes
  const result = email && password && password.length <= 200 ? await signIn(email, password) : "invalido";
  if (result === "ok") redirect("/admin/pedidos");
  return {
    email,
    error: result === "bloqueado" ? "Demasiadas tentativas. Espera 15 minutos e tenta outra vez." : "Email ou palavra-passe errados.",
  };
}

export async function logout() {
  await signOut();
  redirect("/admin/entrar");
}
