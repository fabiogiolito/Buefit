"use server";

import { refresh } from "next/cache";
import { db } from "@/db";
import { readSettings } from "@/db/catalog";
import { endSession, failCode, redeemCustomerCode, reserveCode, useCode as redeemCode, type CodeResult, type CustomerCodeResult, type NewSession } from "@/db/customer-login";
import { normalizePhone } from "@/lib/phone";
import { clearSessionCookie, saveSessionCookie, sessionToken } from "@/server/customer";
import { clientIp, errorCode } from "@/server/request";
import { sendTemplate, whatsappMode } from "@/server/whatsapp";

/* Públicas. Nenhuma resposta diz se o número já é cliente. */

export type RequestResult = { ok: true; challenge: string } | { ok: false; reason: "invalido" | "pais" | "limite" | "falha" };

export async function requestCode(input: string): Promise<RequestResult> {
  try {
    if (whatsappMode() === "desligado") return { ok: false, reason: "falha" };
    const phone = typeof input === "string" ? normalizePhone(input.slice(0, 40)) : null;
    if (!phone) return { ok: false, reason: "invalido" };
    const { login } = await readSettings(db);
    if (!login.countries.some((code) => phone.startsWith(`+${code}`))) return { ok: false, reason: "pais" };
    const reserved = await reserveCode(db, phone, await clientIp(), login.dailyCodes);
    if (!reserved) return { ok: false, reason: "limite" };

    // O botão do modelo cria-se como OTP, mas envia-se como `url`.
    const parameters = [{ type: "text", text: reserved.code }];
    const sent = await sendTemplate(phone, "codigo_entrada", [{ type: "body", parameters }, { type: "button", sub_type: "url", index: "0", parameters }]);
    if (sent.ok) return { ok: true, challenge: reserved.challenge };
    await failCode(db, reserved.id, sent.error);
  } catch (error) {
    console.error("Falha a pedir um código:", errorCode(error));
  }
  return { ok: false, reason: "falha" };
}

async function startSession({ token, expiresAt }: NewSession) {
  const previous = await sessionToken();
  if (previous) await endSession(db, previous); // o cookie só guarda uma
  await saveSessionCookie(token, expiresAt);
}

export type ConfirmResult = { ok: true } | { ok: false; reason: Extract<CodeResult, { ok: false }>["reason"] | "falha" };

export async function confirmCode(challenge: string, code: string): Promise<ConfirmResult> {
  if (typeof challenge !== "string" || !/^[\w-]{43}$/.test(challenge) || typeof code !== "string" || !/^\d{6}$/.test(code)) return { ok: false, reason: "expirado" };
  try {
    const result = await db.transaction((tx) => redeemCode(tx, challenge, code));
    if (!result.ok) return result;
    await startSession(result);
  } catch (error) {
    console.error("Falha a confirmar um código:", errorCode(error));
    return { ok: false, reason: "falha" };
  }
  refresh();
  return { ok: true };
}

export type EnterResult = { ok: true } | Extract<CustomerCodeResult, { ok: false }> | { ok: false; reason: "falha" };

/* Com o código de cliente, escrito ou vindo do link. A resposta a um código errado é sempre a mesma: não diz se existiu, se foi anulado nem de quem era. */
export async function enterWithCode(input: string): Promise<EnterResult> {
  if (typeof input !== "string" || !input.trim()) return { ok: false, reason: "falha" };
  try {
    const ip = await clientIp();
    const result = await db.transaction((tx) => redeemCustomerCode(tx, input.slice(0, 2000), ip));
    if (!result.ok) return result;
    await startSession(result);
  } catch (error) {
    console.error("Falha a entrar com um código de cliente:", errorCode(error));
    return { ok: false, reason: "falha" };
  }
  refresh();
  return { ok: true };
}

export async function leave(): Promise<void> {
  const token = await sessionToken();
  if (token) await endSession(db, token);
  await clearSessionCookie();
  refresh();
}
