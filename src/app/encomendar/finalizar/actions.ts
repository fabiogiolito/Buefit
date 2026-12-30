"use server";

import { db } from "@/db";
import { renewSession } from "@/db/customer-login";
import { saveSessionCookie, sessionToken } from "@/server/customer";
import { createOrder, type OrderInput, type OrderResult } from "@/server/orders";
import { clientIp, errorCode } from "@/server/request";

/* Pública. O que chega aqui é validado e recalculado em createOrder(). */
export async function submitOrder(input: OrderInput): Promise<OrderResult> {
  const token = await sessionToken();
  let result: OrderResult;
  try {
    result = await createOrder(input, await clientIp(), token);
  } catch (error) {
    console.error("Falha a criar um pedido da loja:", errorCode(error));
    return { ok: false, reason: "erro" };
  }
  if (result.ok && token) {
    try {
      const expiresAt = await renewSession(db, token);
      if (expiresAt) await saveSessionCookie(token, expiresAt);
    } catch (error) {
      console.error("Falha a renovar a sessão de um cliente:", errorCode(error)); // o pedido já ficou gravado
    }
  }
  return result;
}
