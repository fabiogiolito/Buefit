"use client";

/* Estado da loja no browser. O localStorage é a fonte: as páginas partilham-no sem provider e dois
   separadores abertos ficam sincronizados. Sem localStorage, vive em memória até se fechar a página. */
import { useSyncExternalStore } from "react";
import { parseLines, type CartLine } from "@/lib/cart";
import { isDate } from "@/lib/dates";
import type { Period } from "@/lib/menu";

const listeners = new Set<() => void>();
const memory = new Map<string, string | null>(); // só o que não coube ou não se pôde guardar

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function stored<T>(key: string, parse: (raw: string) => T, empty: T, serialize: (value: T) => string = JSON.stringify) {
  let last: { raw: string | null; value: T } = { raw: null, value: empty };
  const get = (): T => {
    let raw = memory.get(key) ?? null;
    if (!memory.has(key)) try { raw = localStorage.getItem(key); } catch {}
    if (raw === last.raw) return last.value; // o mesmo objeto enquanto nada mudar
    let value = empty;
    if (raw !== null) try { value = parse(raw); } catch {}
    last = { raw, value };
    return value;
  };
  const set = (value: T | null) => {
    const raw = value === null ? null : serialize(value);
    try {
      if (raw === null) localStorage.removeItem(key);
      else localStorage.setItem(key, raw);
      memory.delete(key);
    } catch {
      memory.set(key, raw);
    }
    listeners.forEach((listener) => listener());
  };
  return { get, set, use: () => useSyncExternalStore(subscribe, get, () => empty) };
}

const record = (raw: string) => (JSON.parse(raw) ?? {}) as Record<string, unknown>;
const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

export const cart = stored<CartLine[]>("buefit-carrinho-v3", (raw) => parseLines(JSON.parse(raw)), []);

export const customer = stored("buefit-cliente-v1", (raw) => {
  const saved = record(raw);
  return { name: text(saved.name, 80), phone: text(saved.phone, 20), address: text(saved.address, 500) };
}, { name: "", phone: "", address: "" });

export const lastOrder = stored<{ lines: CartLine[]; menu: Period | null } | null>("buefit-ultima-v1", (raw) => {
  const saved = record(raw);
  const lines = parseLines(saved.lines);
  const menu = (saved.menu ?? {}) as Record<string, unknown>; // as encomendas mais antigas não o têm
  const [startsOn, endsOn] = [text(menu.startsOn, 10), text(menu.endsOn, 10)];
  return lines.length ? { lines, menu: isDate(startsOn) && isDate(endsOn) ? { startsOn, endsOn } : null } : null;
}, null);

/* Do site antigo: a zona era guardada pelo nome, agora é o id. Ler com findZone(). */
export const zoneChoice = stored("buefit-zone", String, "", String);

export const dietChoice = stored<string[]>("buefit-diets", (raw) => {
  const saved: unknown = JSON.parse(raw);
  return Array.isArray(saved) ? saved.filter((key) => typeof key === "string") : [];
}, []);

/* Chave de idempotência do envio em curso, com o conteúdo a que se refere: repetir o mesmo envio
   usa a mesma chave, mudar alguma coisa cria outra. */
const attempt = stored<{ key: string; content: string } | null>("buefit-envio-v1", (raw) => {
  const { key, content } = record(raw);
  return typeof key === "string" && typeof content === "string" ? { key, content } : null;
}, null);

export function attemptKey(content: string): string {
  const current = attempt.get();
  if (current?.content === content) return current.key;
  const key = crypto.randomUUID();
  attempt.set({ key, content });
  return key;
}
export const clearAttempt = () => attempt.set(null);

/* O que se está a preencher ao finalizar e não é da ficha: sobrevive a recarregar a página.
   address: o id da morada guardada. method: o id do método ou "creditos". rest: o método para o que os créditos não pagam. */
export const checkoutDraft = stored("buefit-finalizar-v1", (raw) => {
  const saved = record(raw);
  return { date: text(saved.date, 10) || null, notes: text(saved.notes, 500), address: text(saved.address, 36), method: text(saved.method, 10), rest: text(saved.rest, 10) };
}, { date: null as string | null, notes: "", address: "", method: "", rest: "" });

/* O código à espera de ser escrito, para retomar depois de ir ao WhatsApp. Deixa de servir ao fim de 10 minutos. */
export const CODE_LIFE = 10 * 6e4;
export const pendingCode = stored<{ challenge: string; phone: string; sentAt: number } | null>("buefit-codigo-v1", (raw) => {
  const { challenge, phone, sentAt } = record(raw);
  return typeof challenge === "string" && typeof phone === "string" && typeof sentAt === "number" ? { challenge, phone, sentAt } : null;
}, null);

export const startCode = (challenge: string, phone: string) => pendingCode.set({ challenge, phone, sentAt: Date.now() });

/* O identificador (publicId) do cliente a quem pertencem os dados deste aparelho. Só customer-bar.tsx o muda. */
export const OWNER_KEY = "buefit-dono-v1";
export const owner = stored<string | null>(OWNER_KEY, String, null, String);

/* A página de onde se foi para /login, para voltar. Só neste separador: um link aberto noutro sítio vai para a loja. */
const PLACE = "buefit-voltar";
export const rememberPlace = () => { try { sessionStorage.setItem(PLACE, location.pathname + location.search); } catch {} };
export function takePlace(): string {
  try {
    const place = sessionStorage.getItem(PLACE);
    sessionStorage.removeItem(PLACE);
    return place ?? "/encomendar";
  } catch {
    return "/encomendar";
  }
}

/* A hora daqui a uns segundos, para mostrar quanto falta. */
export const inSeconds = (seconds: number) => Date.now() + seconds * 1000;

/* Ao sair: tudo o que é da pessoa. O carrinho fica. */
export function forgetDevice() {
  for (const item of [customer, zoneChoice, checkoutDraft, dietChoice, lastOrder, attempt, pendingCode, owner]) item.set(null);
}

/* false no servidor e na hidratação: antes disso ainda não se sabe o que está guardado. */
const never = () => () => {};
export const useHydrated = () => useSyncExternalStore(never, () => true, () => false);
