"use client";

import { useTransition } from "react";
import { Button, Dropdown, ListDivider, ListItem, toast, type ToastOptions } from "uizg";
import type { StatusResult } from "@/db/orders";
import { orderNumber } from "@/lib/format";
import { nextStep, orderStatuses, statusLabels, type OrderStatus } from "@/lib/orders";
import { creditMessage, isConfirmed } from "@/lib/credits";
import { restore, setStatus } from "./actions";
import { confirmCredits, type CreditOrder } from "./confirm-credits";
import { attempt } from "../attempt";

/* Só a última mudança se anula pela notificação: várias empilhadas tapavam a lista no telemóvel. */
let lastToast = "";
const announce = (options: ToastOptions) => {
  if (lastToast) toast.dismiss(lastToast);
  lastToast = toast(options);
};

type Props = {
  order: CreditOrder;
  /* Avisa o formulário aberto da nova versão do pedido. */
  onVersion?: (previous: string, version: string) => void;
  className?: string;
};

/* O passo seguinte num toque, e um menu para ir para qualquer outro estado ou arquivar. */
export function StatusActions({ order, onVersion, className }: Props) {
  const [pending, startTransition] = useTransition();
  const { id, status } = order;
  const number = orderNumber(order.reference);
  const next = nextStep[status];

  const run = (action: () => Promise<StatusResult>) => startTransition(async () => {
    const result = await attempt(action);
    if (!result) return;
    if (!result.ok) {
      announce({
        title: `${number} já tinha sido alterado`,
        description: result.current ? `Está agora como “${statusLabels[result.current]}”. Nada foi mudado.` : "O pedido não foi encontrado.",
        color: "warning",
      });
      return;
    }
    const { from, to } = result;
    onVersion?.(result.previousVersion, result.version);
    announce({
      title: `${number}: ${statusLabels[to]}`,
      description: [creditMessage(result.credits), to === "aprovado" && result.paymentStatus === "por_combinar" && "Falta registar o método de pagamento."].filter(Boolean).join(" ") || undefined,
      color: "success",
      duration: 8000,
      actions: (dismiss) => <Button size="sm" onClick={() => { dismiss(); run(() => setStatus(id, to, from)); }}>Anular</Button>,
    });
  });
  // Um segundo toque enquanto o primeiro não acabou não faz nada.
  const change = async (to: OrderStatus) => {
    if (!pending && (!isConfirmed(to) || await confirmCredits(order))) run(() => setStatus(id, status, to));
  };

  if (status === "arquivado") {
    return (
      <div className={className}>
        <Button icon="archiveRestore" aria-disabled={pending} onClick={() => pending || run(() => restore(id))}>Repor<span className="visually-hidden"> {number}</span></Button>
      </div>
    );
  }
  return (
    <div className={className}>
      {next && (
        <Button variant="fill" color="primary" aria-disabled={pending} onClick={() => change(next.to)}>
          {next.label}<span className="visually-hidden"> {number}</span>
        </Button>
      )}
      <Dropdown icon="more" hideChevron align="right" menuSize="md" triggerLabel={`Mudar estado de ${number}`}>
        {orderStatuses.filter((s) => s !== status && s !== "arquivado").map((s) => (
          <ListItem key={s} label={`Mudar para ${statusLabels[s].toLowerCase()}`} onClick={() => change(s)} />
        ))}
        <ListDivider />
        <ListItem icon="archive" label="Arquivar" onClick={() => change("arquivado")} />
      </Dropdown>
    </div>
  );
}
