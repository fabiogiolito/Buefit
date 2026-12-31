import { confirm } from "uizg";
import { isConfirmed, settle } from "@/lib/credits";
import { formatEuro, orderNumber } from "@/lib/format";
import type { OrderStatus } from "@/lib/orders";
import { formatPhone } from "@/lib/phone";

/* balanceCents: o saldo do cliente num pedido por confirmar que quer usar créditos. */
export type CreditOrder = { id: number; reference: string; status: OrderStatus; phone: string | null; phoneVerified: boolean | null; useCredits: boolean; totalCents: number; creditCents: number; receivedCents: number; balanceCents: number };

/* O que vai acontecer aos créditos quando o pedido for confirmado. */
export const onApproval = (o: CreditOrder) => settle(o, { active: o.useCredits, draw: !isConfirmed(o.status), balanceCents: o.balanceCents });

export const phoneWarning = (o: Pick<CreditOrder, "phone" | "phoneVerified">) =>
  o.phoneVerified ? "O cliente estava identificado quando encomendou." : `Confirma que a mensagem veio do WhatsApp deste número: ${formatPhone(o.phone ?? "")}.`;

/* O saldo, o que fica por cobrar e o aviso sobre o número. */
export const creditDetails = (o: CreditOrder) => {
  const { dueCents } = onApproval(o);
  return `Saldo: ${formatEuro(o.balanceCents)}. ${dueCents ? `Ficam ${formatEuro(dueCents)} por cobrar.` : "Não fica nada por cobrar."} ${phoneWarning(o)}`;
};

/* Pergunta antes de gravar um pedido à mão, ou de entregar um por confirmar, que vai descontar créditos: é a proteção contra quem encomenda com o número de outra pessoa.
   Sem nada a descontar, segue sem perguntar. Ao confirmar, a pergunta faz parte da janela (approval.tsx). */
export async function confirmCredits(o: CreditOrder): Promise<boolean> {
  const { creditCents } = onApproval(o);
  if (isConfirmed(o.status) || !creditCents) return true;
  return confirm({
    title: `Descontar ${formatEuro(creditCents)} de créditos em ${orderNumber(o.reference)}?`,
    description: creditDetails(o),
    confirmLabel: "Confirmar e descontar",
  });
}
