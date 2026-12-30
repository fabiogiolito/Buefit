"use server";

import { refresh } from "next/cache";
import { db, type Tx } from "@/db";
import { removeAddress, saveAddress, setDefaultAddress, type AddressResult } from "@/db/addresses";
import { customerBySession } from "@/db/customer-login";
import { sessionToken } from "@/server/customer";
import { FIELD_LIMITS } from "@/server/orders";
import { errorCode } from "@/server/request";
import { readZones } from "@/server/settings";

/* Públicas. Quem é o cliente diz sempre a sessão, nunca o browser: só se mexe nas moradas dele. */

export type AddressChange = AddressResult | { ok: false; reason: "sessao" | "invalida" | "erro" };

const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

async function withCustomer(work: (tx: Tx, customerId: number) => Promise<AddressChange>): Promise<AddressChange> {
  try {
    const token = await sessionToken();
    const result = await db.transaction(async (tx): Promise<AddressChange> => {
      const customer = token && await customerBySession(tx, token);
      return customer ? work(tx, customer.id) : { ok: false, reason: "sessao" };
    });
    if (result.ok || result.reason === "sessao" || result.reason === "missing") refresh(); // a página mostra o que há agora
    return result;
  } catch (error) {
    console.error("Falha a mudar uma morada:", errorCode(error));
    return { ok: false, reason: "erro" };
  }
}

/* `id` null cria uma nova. */
export async function saveMyAddress(id: string | null, address: string, zoneId: number): Promise<AddressChange> {
  const text = typeof address === "string" ? address.trim() : "";
  if ((id !== null && !isId(id)) || !text || text.length > FIELD_LIMITS.address || text.includes("\0")) return { ok: false, reason: "invalida" };
  return withCustomer(async (tx, customerId) =>
    (await readZones(tx)).some((z) => z.id === zoneId) ? saveAddress(tx, customerId, id, { address: text, zoneId }) : { ok: false, reason: "invalida" });
}

export async function changeMyAddress(id: string, change: "padrao" | "remover"): Promise<AddressChange> {
  if (!isId(id) || (change !== "padrao" && change !== "remover")) return { ok: false, reason: "invalida" };
  return withCustomer(async (tx, customerId) =>
    (await (change === "remover" ? removeAddress : setDefaultAddress)(tx, customerId, id)) ? { ok: true, id } : { ok: false, reason: "missing" });
}
