import { confirm } from "uizg";
import { isConfirmed, settle } from "@/lib/credits";
import { formatEuro, orderNumber } from "@/lib/format";
import type { OrderStatus } from "@/lib/orders";
import { formatPhone } from "@/lib/phone";

/* balanceCents: o saldo do cliente num pedido por aprovar que quer usar créditos. */
export type CreditOrder = { id: number; reference: string; status: OrderStatus; phone: string | null; phoneVerified: boolean | null; useCredits: boolean; totalCents: number; creditCents: number; receivedCents: number; balanceCents: number };

/* O que vai acontecer aos créditos quando o pedido for aprovado. */
export const onApproval = (o: CreditOrder) => settle(o, { active: o.useCredits, draw: !isConfirmed(o.status), balanceCents: o.balanceCents });

export const phoneWarning = (o: Pick<CreditOrder, "phone" | "phoneVerified">) =>
  o.phoneVerified ? "O cliente estava identificado quando encomendou." : `Confirma que a mensagem veio do WhatsApp deste número: ${formatPhone(o.phone ?? "")}.`;

/* Pergunta antes de confirmar um pedido que vai descontar créditos: é a proteção contra quem encomenda com o número de outra pessoa.
   Sem nada a descontar, segue sem perguntar. */
export async function confirmCredits(o: CreditOrder): Promise<boolean> {
  const { creditCents, dueCents } = onApproval(o);
  if (isConfirmed(o.status) || !creditCents) return true;
  return confirm({
    title: `Descontar ${formatEuro(creditCents)} de créditos em ${orderNumber(o.reference)}?`,
    description: `Saldo: ${formatEuro(o.balanceCents)}. ${dueCents ? `Ficam ${formatEuro(dueCents)} por cobrar.` : "Não fica nada por cobrar."} ${phoneWarning(o)}`,
    confirmLabel: "Confirmar e descontar", cancelLabel: "Cancelar",
  });
}
