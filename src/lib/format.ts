const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });

/* 760 → '7,60 €' (com espaço que não quebra) */
export const formatEuro = (cents: number) => euro.format(cents / 100 + 0); // + 0: um desconto a zero chega como -0

/* '7,60', '7.6', '7 €' → cêntimos; null se não for um valor válido. Para formulários do admin. */
export function parseEuro(text: string): number | null {
  const match = text.replace(/[\s€]/g, "").match(/^(\d{1,6})(?:[.,](\d{1,2}))?$/);
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}

/* 760 → '7,60', para pré-preencher um campo que se lê com parseEuro() */
export const euroInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/* 'K7QF2M' → '#K7QF2M'. Recebe orders.reference, nunca o id. */
export const orderNumber = (reference: string) => `#${reference}`;

/* Preenche {marcadores} dos modelos de mensagem; os desconhecidos ficam como estão, para se notar o erro. */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (all, key: string) => (Object.hasOwn(values, key) ? values[key] : all));
}

/* Link para abrir a conversa, com mensagem opcional. */
export function whatsappUrl(phone: string, message?: string): string {
  return `https://wa.me/${phone.replace(/\D/g, "")}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}
