/* Referências dos pedidos e códigos de cliente: letras e algarismos sem os que se confundem (0/O, 1/I/L). */
import { createHash, randomInt } from "node:crypto";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const randomText = (length: number) => Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const only = (length: number) => new RegExp(`^[${ALPHABET}]{${length}}$`);

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/* 'K7QF2M'. Serve para falar do pedido; não abre nada. */
const REFERENCE = 6;
export const randomReference = () => randomText(REFERENCE);
export function parseReference(input: string): string | null {
  const text = input.replace(/^#\s*/, "").toUpperCase();
  return only(REFERENCE).test(text) ? text : null;
}

/* 'K7QF2M-V4XN8RTB': o número do pedido, para se reconhecer o link, e 8 caracteres ao acaso (39 bits), que são o segredo. */
export const randomOrderToken = (reference = randomReference()) => `${reference}-${randomText(8)}`;
export const isOrderToken = (text: string) => new RegExp(`^[${ALPHABET}]{${REFERENCE}}-[${ALPHABET}]{8}$`).test(text);
export const tokenReference = (token: string) => token.slice(0, REFERENCE);

/* 24 caracteres são 118 bits. Com este alfabeto, 20 ficavam em 99. */
const CODE = 24;
export const randomCustomerCode = () => randomText(CODE).match(/.{4}/g)!.join("-");
/* Aceita minúsculas, espaços, traços, o link inteiro ou a mensagem com o link. null = não pode ser um código. */
export function parseCustomerCode(input: string): string | null {
  const text = (input.match(/\/login\/?#([\w-]+)/)?.[1] ?? input).replace(/[^a-z0-9]/gi, "").toUpperCase();
  return only(CODE).test(text) ? text : null;
}
/* Guarda-se só isto. O código é aleatório e comprido: não precisa de sal nem de uma função lenta. */
export const customerCodeHash = (code: string) => sha256(parseCustomerCode(code)!);
