/* Créditos num pedido: quanto se desconta, quanto falta cobrar e o que muda no pagamento.
   Puro: serve o servidor, a pré-visualização e os testes. Quem grava é src/db/credits.ts. */
import { lisbonNow } from "./dates.ts";
import { formatEuro } from "./format.ts";
import { confirmedStatuses, type OrderStatus, type PaymentStatus } from "./orders.ts";

export const creditSources = ["troca", "pago_antes"] as const;
export type CreditSource = (typeof creditSources)[number];
export const sourceLabels: Record<CreditSource, string> = { troca: "Troca ou oferta", pago_antes: "Pago antes" };

/* Só com o pedido confirmado pela equipa é que os créditos ficam descontados e ele entra na rota. */
export const isConfirmed = (s: OrderStatus) => (confirmedStatuses as readonly OrderStatus[]).includes(s);

export type OrderMoney = { totalCents: number; creditCents: number; receivedCents: number };

export const dueCents = (o: OrderMoney) => Math.max(0, o.totalCents - o.creditCents - o.receivedCents);
export const paidByCredits = (o: { totalCents: number; creditCents: number }) => o.creditCents > 0 && o.creditCents >= o.totalCents;
/* O {total} das mensagens: o que falta cobrar ou, se não faltar nada, o total menos os créditos. */
export const messageTotal = (o: OrderMoney) => dueCents(o) || o.totalCents - o.creditCents;

/* active: confirmado e com créditos ligados. draw: pode ir buscar mais ao saldo; editar só mantém ou devolve. */
export function settle(o: OrderMoney, r: { active: boolean; draw: boolean; balanceCents: number }) {
  const needed = Math.max(0, o.totalCents - o.receivedCents);
  const creditCents = r.active ? Math.min(needed, o.creditCents + (r.draw ? r.balanceCents : 0)) : 0;
  return { creditCents, dueCents: needed - creditCents };
}

/* Quanto de `creditCents` vem de trocas. Ao descontar gasta-se primeiro o saldo de troca; ao devolver, volta primeiro o pago antes. */
export const tradePart = (before: { creditCents: number; tradeCreditCents: number }, creditCents: number, tradeBalanceCents: number) =>
  creditCents > before.creditCents
    ? before.tradeCreditCents + Math.min(creditCents - before.creditCents, tradeBalanceCents)
    : Math.min(before.tradeCreditCents, creditCents);

export type Payment = { paymentStatus: PaymentStatus; paidAt: Date | null };

/* Só interessa o dia: ao meio-dia UTC é o mesmo em Lisboa todo o ano. */
export const paidAtOn = (date: string) => new Date(`${date}T12:00:00Z`);

export function paymentAfter(o: Payment & { paymentMethodId: number | null; receivedCents: number }, result: ReturnType<typeof settle>, now: Date): Payment {
  if (!result.dueCents && (result.creditCents || o.receivedCents)) return { paymentStatus: "pago", paidAt: o.paidAt ?? paidAtOn(lisbonNow(now).date) };
  if (o.paymentStatus === "pago" && result.dueCents) return { paymentStatus: o.paymentMethodId || o.receivedCents ? "a_cobrar" : "por_combinar", paidAt: null };
  return { paymentStatus: o.paymentStatus, paidAt: o.paidAt };
}

/* ---------- Textos ---------- */

/* O que uma ação fez aos créditos de um pedido. */
export type CreditChange = { beforeCents: number; afterCents: number; dueCents: number };

/* 'Descontados 10,00 € de créditos. Faltam 30,00 €.' · 'Devolvidos 10,00 € ao saldo.' */
export function creditMessage({ beforeCents, afterCents, dueCents }: CreditChange): string | undefined {
  if (afterCents > beforeCents) return `Descontados ${formatEuro(afterCents - beforeCents)} de créditos. ${dueCents ? `Faltam ${formatEuro(dueCents)}.` : "Não falta cobrar nada."}`;
  if (afterCents < beforeCents) return `Devolvidos ${formatEuro(beforeCents - afterCents)} ao saldo.`;
  return undefined;
}

/* '74,00 € por cobrar' · '74,00 € · faltam 54,00 €' · '74,00 € · pago' */
export function dueText(o: OrderMoney): string {
  const due = dueCents(o);
  const total = formatEuro(o.totalCents);
  return !due ? `${total} · pago` : due === o.totalCents ? `${total} por cobrar` : `${total} · faltam ${formatEuro(due)}`;
}

/* '10,00 € em créditos · faltam 30,00 €', sem o que não interessa; null num pedido sem créditos nem recebido em parte. */
export function moneyDetail(o: OrderMoney): string | null {
  const due = dueCents(o);
  if (!o.creditCents && !(o.receivedCents && due)) return null;
  return [
    o.creditCents > 0 && `${formatEuro(o.creditCents)} em créditos`,
    o.receivedCents > 0 && due > 0 && `${formatEuro(o.receivedCents)} recebidos`,
    due > 0 && `faltam ${formatEuro(due)}`,
  ].filter(Boolean).join(" · ");
}
