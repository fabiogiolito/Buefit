"use server";

import { headers } from "next/headers";
import { createOrder, type OrderInput, type OrderResult } from "@/server/orders";

/* Pública. O que chega aqui é validado e recalculado em createOrder(). */
export async function submitOrder(input: OrderInput): Promise<OrderResult> {
  // Na Vercel este cabeçalho é escrito pela plataforma, o visitante não o consegue falsificar.
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  try {
    return await createOrder(input, ip);
  } catch (error) {
    // Só o código: os erros do Drizzle trazem os parâmetros da consulta, ou seja, nome, telemóvel e morada.
    const { name, code, cause } = error as { name?: string; code?: string; cause?: { code?: string } };
    console.error("Falha a criar um pedido da loja:", cause?.code ?? code ?? name ?? "desconhecido");
    return { ok: false, reason: "erro" };
  }
}
