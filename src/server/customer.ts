import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { db } from "@/db";
import { listAddresses } from "@/db/addresses";
import { balanceOf } from "@/db/credits";
import { customerBySession } from "@/db/customer-login";

/* A sessão do cliente na loja, separada da da equipa (src/server/auth.ts). */
const COOKIE = "buefit_cliente";

export const sessionToken = async () => (await cookies()).get(COOKIE)?.value || null;

/* Só em server actions: uma página não pode gravar cookies ao ser desenhada. */
export async function saveSessionCookie(token: string, expires: Date) {
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires });
}
export async function clearSessionCookie() {
  (await cookies()).delete(COOKIE);
}

/* O cliente desta sessão, ou null. É a única forma de a loja saber quem é e que saldo tem. Uma só leitura por pedido,
   sempre dentro de <Suspense> e nunca dentro de "use cache". Vai para o browser: `id` é o publicId, nunca o id da base de dados. */
export const currentCustomer = cache(async () => {
  const token = await sessionToken();
  const customer = token && await customerBySession(db, token);
  if (!customer) return null;
  const { id, publicId, name, phone, companyName, discountPercent } = customer;
  const saved = await listAddresses(db, id);
  return { id: publicId, name, phone, zoneId: saved[0]?.zoneId ?? null, addresses: saved.filter((a) => a.address), companyName, discountPercent, balanceCents: (await balanceOf(db, id)).totalCents };
});
export type Me = NonNullable<Awaited<ReturnType<typeof currentCustomer>>>;
