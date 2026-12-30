/* Avisos do pedido por WhatsApp: textos, valores e regras. Puro: serve o envio, o admin e os testes.
   Os textos ficam no código, e não na base de dados, porque têm de ser iguais aos aprovados pela Meta. Mudar um destes
   é submeter outra vez o modelo. */
import { dueCents, type OrderMoney } from "./credits.ts";
import { formatDate } from "./dates.ts";
import { formatEuro, whatsappUrl } from "./format.ts";
import type { OrderStatus } from "./orders.ts";
import { formatPhone } from "./phone.ts";
import { inRoute } from "./route.ts";

export type NoticeKind = "confirmado" | "a_caminho";
export type NoticeStatus = "por_enviar" | "enviado" | "entregue" | "falhou" | "simulado";

export const NOTICE_FOOTER = "Para deixar de receber avisos, responde PARAR.";
export const noticeTemplates: Record<NoticeKind, { name: string; title: string; setting: "confirmed" | "onTheWay"; body: string }> = {
  confirmado: {
    name: "pedido_confirmado", title: "Pedido confirmado", setting: "confirmed",
    body: `Olá {{1}}! O teu pedido {{2}} da Bué FIT! está confirmado.

Entrega: {{3}}
Pagamento: {{4}}

Dúvidas? Fala connosco pelo WhatsApp {{5}}, onde a equipa responde.`,
  },
  a_caminho: {
    name: "pedido_a_caminho", title: "Pedido a caminho", setting: "onTheWay",
    body: `Olá {{1}}! O teu pedido {{2}} da Bué FIT! já saiu para entrega e chega hoje.

Dúvidas? Fala connosco pelo WhatsApp {{3}}, onde a equipa responde.`,
  },
};

export type Reply = "outra" | "parar" | "voltar";
export const replyText = (reply: Reply, teamPhone: string) => ({
  outra: `Este número só envia avisos e ninguém lê as respostas. Para falar com a equipa Bué FIT!, escreve para ${formatPhone(teamPhone)}: ${whatsappUrl(teamPhone)}`,
  parar: "Está feito. Não voltas a receber avisos dos teus pedidos neste número. Se mudares de ideias, responde VOLTAR.",
  voltar: "Está feito. Voltas a receber os avisos dos teus pedidos neste número.",
})[reply];

/* ---------- Valores ---------- */

export type NoticeOrder = OrderMoney & { reference: string; customerName: string | null; deliveryDate: string };

/* A primeira palavra. A Meta recusa valores vazios e quebras de linha. */
const firstName = (name: string | null) => [...((name ?? "").replace(/\p{C}/gu, " ").trim().split(/\s+/)[0])].slice(0, 40).join("") || "cliente";

export function noticeParams(kind: NoticeKind, order: NoticeOrder, teamPhone: string): string[] {
  const start = [firstName(order.customerName), order.reference];
  const phone = formatPhone(teamPhone);
  if (kind === "a_caminho") return [...start, phone];
  const due = dueCents(order);
  const payment = due ? `faltam ${formatEuro(due)}${order.creditCents ? ", já com os teus créditos descontados" : ""}` : "já está pago";
  return [...start, formatDate(order.deliveryDate), payment, phone];
}

export const exampleOrder: NoticeOrder = { reference: "K7QF2M", customerName: "Maria", deliveryDate: "2027-01-04", totalCents: 3000, creditCents: 0, receivedCents: 0 };

export const renderNotice = (kind: NoticeKind, params: string[]) =>
  `${noticeTemplates[kind].body.replace(/\{\{(\d)\}\}/g, (_, n: string) => params[Number(n) - 1])}\n\n${NOTICE_FOOTER}`;

/* ---------- Regras ---------- */

/* O "a caminho" é de cada entrega: noutro dia pode sair outro. */
export const noticeKey = (kind: NoticeKind, order: { id: number; deliveryDate: string }) => (kind === "confirmado" ? `confirmado:${order.id}` : `a_caminho:${order.id}:${order.deliveryDate}`);

/* Porque é que este pedido não recebe avisos; null = recebe. `stopped`: o número pediu para parar. */
export function noticeBlock(o: { customerId: number | null; customerPhone: string | null; noticesConsent: boolean; idempotencyKey: string | null; phoneVerified: boolean | null; stopped: boolean }): string | null {
  if (o.customerId === null || !o.customerPhone) return "cliente apagado";
  if (o.stopped) return "o cliente pediu para parar";
  if (o.noticesConsent) return null;
  if (!o.idempotencyKey) return "pedido registado pela equipa";
  return o.phoneVerified === null ? "telemóvel mudado pela equipa, ou pedido anterior aos avisos" : "o cliente não viu a frase dos avisos ao encomendar";
}

/* O aviso ainda faz sentido? Pergunta-se ao pôr em fila e outra vez na hora de enviar. */
export function noticeApplies(kind: NoticeKind, o: { status: OrderStatus; deliveryDate: string; dispatchedAt: Date | null }, today: string): boolean {
  if (kind === "confirmado") return (o.status === "aprovado" || o.status === "em_preparacao") && o.deliveryDate >= today;
  return inRoute(o.status) && o.status !== "entregue" && o.dispatchedAt !== null && o.deliveryDate === today;
}

/* Não se sabe se a mensagem chegou: repetir pode dar duas. Um 5xx sem código da Meta conta também. */
export const UNCERTAIN = ["sem_resposta", "timeout", "rede"];
export const isUncertain = (error: string | null) => !!error && (UNCERTAIN.includes(error) || /^5\d\d$/.test(error));

const errors: Record<string, string> = {
  expirou: "Ficou mais de 12 horas por enviar, por isso já não saiu sozinho",
  sem_telemovel: "Falta um número de WhatsApp da equipa válido, em Loja",
  desligado: "O WhatsApp não está ligado",
  131026: "Este número não tem WhatsApp ou não pode receber a mensagem",
  131042: "Há um problema com o pagamento na conta da Meta",
  190: "A chave do WhatsApp expirou",
  132000: "O modelo da mensagem está errado ou por aprovar na Meta",
  132001: "O modelo da mensagem está errado ou por aprovar na Meta",
  132015: "A Meta pôs o modelo da mensagem em pausa",
  130429: "Demasiados envios em pouco tempo",
  131048: "Demasiados envios em pouco tempo",
  131056: "Demasiados envios em pouco tempo",
};
export const noticeError = (code: string | null) =>
  isUncertain(code) ? "A ligação caiu a meio: não se sabe se a mensagem chegou" : errors[code ?? ""] ?? `A Meta recusou (código ${code ?? "desconhecido"})`;

/* Durante um minuto, uma tentativa sem resposta ainda está a decorrer. */
export const CLAIM_MS = 60_000;
export type NoticeState = NoticeStatus | "a_enviar";
export const noticeState = (n: { status: NoticeStatus; error: string | null; claimedAt: Date | null }, now: Date): NoticeState =>
  n.status === "falhou" && n.error === "sem_resposta" && n.claimedAt && now.getTime() - n.claimedAt.getTime() < CLAIM_MS ? "a_enviar" : n.status;
/* O cliente já foi avisado, ou vai ser sem ninguém fazer nada: a mensagem à mão seria a segunda. */
export const isNotified = (state: NoticeState) => state !== "falhou" && state !== "simulado";
export const isWaiting = (state: NoticeState) => state === "por_enviar" || state === "a_enviar";
export const noticeLabels: Record<NoticeState, string> = {
  por_enviar: "Por enviar", a_enviar: "A enviar", enviado: "Enviado", entregue: "Entregue", falhou: "Falhou", simulado: "Simulado",
};

export const SOON_TEXT = "O cliente é avisado por WhatsApp dentro de 30 segundos.";

/* ---------- Respostas do cliente ---------- */

/* Só quando é a mensagem inteira, sem olhar a maiúsculas, acentos, pontuação nem emojis. "Cancelar" não conta: pode ser o pedido. */
export function replyCommand(text: string): "parar" | "voltar" | null {
  const word = text.slice(0, 100).normalize("NFD").replace(/[\p{M}\p{P}\p{S}\p{C}]/gu, "").trim().toLowerCase();
  return word === "parar" || word === "stop" ? "parar" : word === "voltar" ? "voltar" : null;
}
