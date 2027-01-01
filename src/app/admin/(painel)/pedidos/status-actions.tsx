"use client";

import { useTransition } from "react";
import { Button, confirm, Dropdown, ListDivider, ListItem } from "uizg";
import type { StatusResult } from "@/db/orders";
import { formatEuro, orderNumber } from "@/lib/format";
import { nextStep, orderStatuses, statusLabels, type OrderStatus } from "@/lib/orders";
import { isConfirmed } from "@/lib/credits";
import { restore, setStatus } from "./actions";
import { announce, announceConflict, changeDetails, openApproval } from "./approval";
import { confirmCredits, type CreditOrder } from "./confirm-credits";
import { attempt } from "../attempt";

type Props = {
  order: CreditOrder;
  /* Avisa o formulário aberto da nova versão do pedido. */
  onVersion?: (previous: string, version: string) => void;
  /* O passo seguinte, quando não é o normal do estado. */
  next?: { to: OrderStatus; label: string };
  /* Cancelar um pedido criado: à vista na página dele, no menu dentro da lista. */
  showCancel?: boolean;
  className?: string;
};

/* O passo seguinte num toque, e um menu para ir para qualquer outro estado ou cancelar. */
export function StatusActions({ order, onVersion, next = nextStep[order.status], showCancel, className }: Props) {
  const [pending, startTransition] = useTransition();
  const { id, status } = order;
  const number = orderNumber(order.reference);

  const run = (action: () => Promise<StatusResult>) => startTransition(async () => {
    const result = await attempt(action);
    if (!result) return;
    if (!result.ok) return announceConflict(number, result);
    const { from, to } = result;
    onVersion?.(result.previousVersion, result.version);
    announce({
      title: `${number}: ${statusLabels[to]}`,
      description: changeDetails(result),
      color: "success",
      duration: 8000,
      actions: (dismiss) => <Button size="sm" onClick={() => { dismiss(); run(() => setStatus(id, to, from)); }}>Anular</Button>,
    });
  });
  // Um segundo toque enquanto o primeiro não acabou não faz nada.
  const change = async (to: OrderStatus) => {
    if (pending) return;
    if (to === "cancelado" && isConfirmed(status) && !(await confirm({
      title: `Cancelar o pedido ${number}?`,
      description: [
        order.creditCents > 0 && (order.phone ? `Os ${formatEuro(order.creditCents)} de créditos descontados voltam ao saldo do cliente.` : "O cliente foi apagado, por isso os créditos já não voltam a nenhum saldo."),
        order.phone && "O cliente não é avisado automaticamente.", "Se te enganares, o pedido volta com “Repor”.",
      ].filter(Boolean).join(" "),
      confirmLabel: "Cancelar pedido", cancelLabel: "Voltar", danger: true,
    }))) return;
    // Confirmar é numa janela à parte, com o dia de entrega e a mensagem.
    if (!isConfirmed(status) && (to === "confirmado" || to === "em_preparacao")) return openApproval({ id, reference: order.reference, to, onVersion });
    if (to !== "entregue" || await confirmCredits(order)) run(() => setStatus(id, status, to));
  };

  if (status === "cancelado") {
    return (
      <div className={className}>
        <Button icon="refresh" aria-disabled={pending} onClick={() => pending || run(() => restore(id))}>Repor<span className="visually-hidden"> {number}</span></Button>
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
      {status === "criado" && showCancel && <Button variant="ghost" aria-disabled={pending} onClick={() => change("cancelado")}>Cancelar pedido<span className="visually-hidden"> {number}</span></Button>}
      <Dropdown icon="more" hideChevron align="right" menuSize="md" triggerLabel={`Mudar estado de ${number}`}>
        {orderStatuses.filter((s) => s !== status && s !== "cancelado").map((s) => (
          <ListItem key={s} label={`Mudar para ${statusLabels[s].toLowerCase()}`} onClick={() => change(s)} />
        ))}
        {!(status === "criado" && showCancel) && <><ListDivider /><ListItem icon="x" label="Cancelar pedido" onClick={() => change("cancelado")} /></>}
      </Dropdown>
    </div>
  );
}
