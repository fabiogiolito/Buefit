"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { db, type Tx } from "@/db";
import { MAX_ADDRESSES, removeAddress, saveAddress, setDefaultAddress, type AddressEdit } from "@/db/addresses";
import { addMovement, type NewMovement } from "@/db/credits";
import { readSettings } from "@/db/catalog";
import { endSessions, setCustomerCode } from "@/db/customer-login";
import { createCustomer, eraseCustomer, findOrCreateCustomer, mergeCustomers, updateCustomer, type CustomerEdit } from "@/db/customers";
import { setStopped } from "@/db/notices";
import { paymentMethods, zones } from "@/db/schema";
import { creditSources, type CreditSource } from "@/lib/credits";
import { isDate, lisbonNow } from "@/lib/dates";
import { formatEuro, parseEuro, whatsappUrl } from "@/lib/format";
import { fillMessage } from "@/lib/messages";
import { normalizePhone } from "@/lib/phone";
import { siteUrl } from "@/lib/site-url";
import { ActionError, attempt, conflict, readId, readInt, type Result } from "@/server/admin";
import { requireUser } from "@/server/auth";
import { publish } from "@/server/cache";
import { saveSettingsIfUnchanged } from "@/server/settings";

const ADDRESS_GONE = "Esta morada já não existe. Recarrega a página.";
const GONE = "Este cliente já não existe. Recarrega a página.";

/* Texto opcional: vazio grava-se como null. */
function optional(value: unknown, field: string, max: number): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length > max || text.includes("\0")) throw new ActionError(`Máximo de ${max} caracteres.`, { [field]: `Máximo de ${max} caracteres.` });
  return text || null;
}

export type CustomerForm = { name: string; phone: string; notes: string; companyName: string; discountPercent: string };
export type AddressForm = { address: string; zoneId: string };
/* `other`: o telemóvel já é deste cliente. Nada foi gravado, e o ecrã propõe juntar os dois. */
export type SavedCustomer = { other: { id: number; name: string | null } | null };

async function readCustomer(input: CustomerForm): Promise<CustomerEdit> {
  const phone = normalizePhone(String(input?.phone ?? "").slice(0, 40));
  if (!phone) throw new ActionError("Número inválido.", { phone: "Número inválido. Fora de Portugal, começa pelo indicativo." });
  const discountPercent = readInt(Number(input.discountPercent || 0), "discountPercent", "Escreve um número inteiro de 0 a 100.", 0, 100);
  return { name: optional(input.name, "name", 120), companyName: optional(input.companyName, "companyName", 120), discountPercent, phone, notes: optional(input.notes, "notes", 10_000) };
}

async function readAddress(input: AddressForm): Promise<AddressEdit> {
  const zoneId = input?.zoneId ? readInt(Number(input.zoneId), "zoneId", "Escolhe uma zona da lista.", 1, 2 ** 31 - 1) : null;
  if (zoneId && !(await db.$count(zones, eq(zones.id, zoneId)))) throw new ActionError("Escolhe uma zona da lista.", { zoneId: "Escolhe uma zona da lista." });
  return { address: optional(input?.address, "address", 500) ?? "", zoneId };
}

export async function saveCustomer(id: number, version: string, input: CustomerForm): Promise<Result<SavedCustomer>> {
  await requireUser();
  return attempt(async () => {
    const edit = await readCustomer(input);
    const result = await db.transaction((tx) => updateCustomer(tx, readId(id), String(version), edit));
    if (!result.ok) {
      if (result.reason === "phone") return { other: result.other };
      throw result.reason === "conflict" ? conflict() : new ActionError(GONE);
    }
    refresh();
    return { other: null };
  });
}

/* ---------- Moradas ---------- */

/* `addressId` null cria uma nova. */
export async function saveCustomerAddress(id: number, addressId: string | null, input: AddressForm): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const edit = await readAddress(input);
    if (!edit.address) throw new ActionError("Escreve a morada.", { address: "Escreve a morada." });
    if (!edit.zoneId) throw new ActionError("Escolhe a zona.", { zoneId: "Escolhe a zona." });
    const result = await db.transaction((tx) => saveAddress(tx, readId(id), addressId === null ? null : String(addressId), edit));
    if (!result.ok) {
      if (result.reason === "repetida") throw new ActionError("Esta morada já está na lista.", { address: "Esta morada já está na lista." });
      throw new ActionError(result.reason === "limite" ? `Cada cliente pode ter até ${MAX_ADDRESSES} moradas. Remove uma primeiro.` : ADDRESS_GONE);
    }
    refresh();
    return undefined;
  });
}

export async function changeCustomerAddress(id: number, addressId: string, change: "padrao" | "remover"): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const work = change === "remover" ? removeAddress : setDefaultAddress;
    if (!(await db.transaction((tx) => work(tx, readId(id), String(addressId))))) throw new ActionError(ADDRESS_GONE);
    refresh();
    return undefined;
  });
}

/* ---------- Link de entrada ---------- */

/* O código só existe nesta resposta: na base de dados fica o hash. Vai depois do #, que o browser não envia a servidor nenhum. */
export type EntryLink = { code: string; link: string; whatsapp: string };

async function newEntryLink(tx: Tx, customerId: number, had: boolean): Promise<EntryLink> {
  const made = await setCustomerCode(tx, customerId, had, true);
  if (!made) throw new ActionError("Alguém mexeu neste link entretanto. Recarrega a página.");
  const link = `${siteUrl}/login#${made.code}`;
  const { messages } = await readSettings(tx);
  return { code: made.code, link, whatsapp: whatsappUrl(made.phone, fillMessage(messages.login, { nome: made.name ?? "", link, codigo: made.code })) };
}

/* Um cliente novo nasce logo com link. Se o número já tiver ficha, `entry` é null e nada muda. */
export async function addCustomer(input: CustomerForm & AddressForm): Promise<Result<{ id: number; entry: EntryLink | null }>> {
  await requireUser();
  return attempt(async () => {
    const fields = { ...await readCustomer(input), ...await readAddress(input) };
    const data = await db.transaction(async (tx) => {
      const { id, created } = await createCustomer(tx, fields);
      return { id, entry: created ? await newEntryLink(tx, id, false) : null };
    });
    refresh();
    return data;
  });
}

/* `had`: o ecrã mostrava um link, e a equipa confirmou que o quer trocar. */
export async function createEntryLink(id: number, had: boolean): Promise<Result<EntryLink>> {
  await requireUser();
  return attempt(async () => {
    const entry = await db.transaction((tx) => newEntryLink(tx, readId(id), had === true));
    refresh();
    return entry;
  });
}

export async function removeEntryLink(id: number): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    if (!(await db.transaction((tx) => setCustomerCode(tx, readId(id), true, false)))) throw new ActionError("Este link já não existe. Recarrega a página.");
    refresh();
    return undefined;
  });
}

/* ---------- Créditos ---------- */

/* `key` nasce ao abrir a janela: enviar outra vez, por toque duplo ou falha de rede, não grava duas vezes. */
export type CreditForm = { amount: string; source: CreditSource | ""; methodId: string; receivedOn: string; note: string; key: string };
type Movement = Omit<NewMovement, "customerId" | "userId">;

const fail = (field: string, message: string) => new ActionError(message, { [field]: message });

async function readMovement(kind: NewMovement["kind"], input: CreditForm): Promise<Movement> {
  const amountCents = parseEuro(String(input?.amount ?? ""));
  if (!amountCents) throw fail("amount", "Escreve um valor acima de zero, por exemplo 10,00.");
  const source = creditSources.find((s) => s === input.source);
  if (!source) throw fail("source", "Escolhe a origem dos créditos.");
  if (typeof input.key !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.key)) throw new ActionError("Recarrega a página e tenta outra vez.");
  let paid: Movement["paid"] = null;
  if (kind === "atribuicao" && source === "pago_antes") {
    const methodId = readInt(Number(input.methodId), "methodId", "Escolhe o método de pagamento.", 1, 2 ** 31 - 1);
    if (!(await db.$count(paymentMethods, and(eq(paymentMethods.id, methodId), eq(paymentMethods.active, true))))) throw fail("methodId", "Escolhe o método de pagamento.");
    const { receivedOn } = input;
    if (typeof receivedOn !== "string" || !isDate(receivedOn) || !receivedOn.startsWith("20")) throw fail("receivedOn", "Escolhe o dia em que o dinheiro entrou.");
    if (receivedOn > lisbonNow().date) throw fail("receivedOn", "Este dia ainda não chegou. Atribui os créditos quando o dinheiro entrar.");
    paid = { methodId, receivedOn };
  }
  return { kind, source, amountCents, paid, note: optional(input.note, "note", 200), key: input.key };
}

async function writeMovement(tx: Tx, movement: NewMovement) {
  const result = await addMovement(tx, movement);
  if (result.ok) return;
  if (result.reason !== "balance") throw new ActionError(result.reason === "missing" ? GONE : "O primeiro envio já tinha ficado gravado, com outros valores. Fecha esta janela e confirma o histórico.");
  const { tradeCents, prepaidCents, totalCents } = result.balance;
  const both = tradeCents > 0 && prepaidCents > 0;
  throw fail("amount", both ? `O saldo ${movement.source === "troca" ? "de troca" : "pago antes"} é de ${formatEuro(movement.source === "troca" ? tradeCents : prepaidCents)}.` : `O saldo é de ${formatEuro(totalCents)}.`);
}

export async function changeCredits(id: number, kind: NewMovement["kind"], input: CreditForm): Promise<Result> {
  const user = await requireUser();
  return attempt(async () => {
    if (kind !== "atribuicao" && kind !== "retirada") throw new ActionError("Pedido inválido.");
    const customerId = readId(id);
    const movement = await readMovement(kind, input);
    await db.transaction((tx) => writeMovement(tx, { ...movement, customerId, userId: user.id }));
    refresh();
    return undefined;
  });
}

/* A um telemóvel, com ou sem ficha. Uma ficha que já existe não muda de nome. */
export async function grantCredits(contact: { phone: string; name: string }, input: CreditForm): Promise<Result<{ id: number; name: string | null; phone: string }>> {
  const user = await requireUser();
  return attempt(async () => {
    const phone = normalizePhone(String(contact?.phone ?? "").slice(0, 40));
    if (!phone) throw fail("phone", "Número inválido. Fora de Portugal, começa pelo indicativo.");
    const name = optional(contact.name, "name", 120);
    const movement = await readMovement("atribuicao", input);
    const customer = await db.transaction(async (tx) => {
      const found = await findOrCreateCustomer(tx, phone, name);
      await writeMovement(tx, { ...movement, customerId: found.id, userId: user.id });
      return found;
    });
    refresh();
    return { id: customer.id, name: customer.name, phone: customer.phone };
  });
}

export async function endCustomerSessions(id: number): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    await endSessions(db, readId(id));
    refresh();
    return undefined;
  });
}

/* Para ou retoma os avisos dos pedidos em todos os números do cliente. */
export async function changeNotices(id: number, on: boolean): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    if (!(await db.transaction((tx) => setStopped(tx, readId(id), on !== true)))) throw new ActionError(GONE);
    refresh();
    return undefined;
  });
}

export async function merge(keepId: number, removeId: number): Promise<Result<{ moved: number }>> {
  await requireUser();
  return attempt(async () => {
    const moved = await db.transaction((tx) => mergeCustomers(tx, readId(keepId), readId(removeId)));
    if (moved === null) throw new ActionError("Um destes registos já foi junto a outro ou apagado. Recarrega a página.");
    return { moved };
  });
}

export async function erase(id: number, typed: string): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    if (typed !== "APAGAR") throw new ActionError("Escreve APAGAR para confirmar.", { typed: "Escreve APAGAR para confirmar." });
    const result = await db.transaction((tx) => eraseCustomer(tx, readId(id)));
    if (!result.ok) throw new ActionError(result.reason === "missing" ? GONE : "Este cliente tem pedidos por entregar. Entrega-os ou cancela-os primeiro.");
    return undefined;
  });
}

export async function saveInactiveDays(days: number, version: string | undefined): Promise<Result> {
  await requireUser();
  return attempt(async () => {
    const inactiveDays = readInt(days, "days", "Escreve um número de dias entre 1 e 999.", 1, 999);
    if (!(await db.transaction((tx) => saveSettingsIfUnchanged(tx, "customers", { inactiveDays }, version)))) throw conflict();
    publish("site");
    return undefined;
  });
}
