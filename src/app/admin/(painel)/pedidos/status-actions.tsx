"use client";

import { useEffect, useRef, useTransition } from "react";
import { Button, confirm, Dropdown, ListDivider, ListItem } from "uizg";
import type { StatusResult } from "@/db/orders";
import { formatEuro, orderNumber } from "@/lib/format";
import { nextStep, orderStatuses, statusLabels, type OrderStatus } from "@/lib/orders";
import { isConfirmed } from "@/lib/credits";
import { restore, setStatus } from "./actions";
import { announce, announceConflict, changeDetails, openApproval } from "./approval";
import { confirmCredits, type CreditOrder } from "./confirm-credits";
import { attempt } from "../attempt";

type Options = {
  /* Avisa o formulário aberto da nova versão do pedido. */
  onVersion?: (previous: string, version: string) => void;
  /* Dentro da transição que grava, para mostrar logo o estado novo. Não se chama nas passagens que abrem a janela de confirmar. */
  onStart?: (id: number, to: OrderStatus) => void;
  /* Para onde vai o foco ao fechar a janela de confirmar. */
  returnFocus?: (id: number) => HTMLElement | null;
};

/* Mudar o estado de um pedido, com as perguntas, a notificação e o Anular. Serve os botões, o menu e o kanban. */
export function useStatusChange({ onVersion, onStart, returnFocus }: Options = {}) {
  const [pending, startTransition] = useTransition();
  // Um segundo toque no mesmo pedido enquanto o primeiro não acabou não faz nada.
  const busy = useRef(new Set<number>());
  useEffect(() => { if (!pending) busy.current.clear(); }, [pending]);

  const run = ({ id, reference }: Pick<CreditOrder, "id" | "reference">, action: () => Promise<StatusResult>, target?: OrderStatus) => {
    const number = orderNumber(reference);
    busy.current.add(id);
    startTransition(async () => {
      if (target) onStart?.(id, target);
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
        actions: (dismiss) => <Button size="sm" onClick={() => { dismiss(); run({ id, reference }, () => setStatus(id, to, from), from); }}>Anular</Button>,
      });
    });
  };
  const change = async (order: CreditOrder, to: OrderStatus) => {
    const { id, reference, status } = order;
    if (busy.current.has(id)) return;
    if (to === "cancelado" && isConfirmed(status) && !(await confirm({
      title: `Cancelar o pedido ${orderNumber(reference)}?`,
      description: [
        order.creditCents > 0 && (order.phone ? `Os ${formatEuro(order.creditCents)} de créditos descontados voltam ao saldo do cliente.` : "O cliente foi apagado, por isso os créditos já não voltam a nenhum saldo."),
        order.phone && "O cliente não é avisado automaticamente.", "Se te enganares, o pedido volta com “Repor”.",
      ].filter(Boolean).join(" "),
      confirmLabel: "Cancelar pedido", cancelLabel: "Voltar", danger: true,
    }))) return;
    // Confirmar é numa janela à parte, com o dia de entrega e a mensagem.
    if (!isConfirmed(status) && (to === "confirmado" || to === "em_preparacao")) return openApproval({ id, reference, to, onVersion, returnFocus: returnFocus && (() => returnFocus(id)) });
    if (to !== "entregue" || await confirmCredits(order)) run(order, () => setStatus(id, status, to), to);
  };
  return { pending, change, putBack: (order: CreditOrder) => { if (!busy.current.has(order.id)) run(order, () => restore(order.id)); } };
}

/* Os três pontos: ir para qualquer outro estado ou, sem `hideCancel`, cancelar. */
export function StatusMenu({ order: { status, reference }, onChange, hideCancel, size }: { order: CreditOrder; onChange: (to: OrderStatus) => void; hideCancel?: boolean; size?: "sm" }) {
  return (
    <Dropdown icon="more" hideChevron align="right" size={size} variant={size && "ghost"} menuSize="md" triggerLabel={`Mudar estado de ${orderNumber(reference)}`}>
      {orderStatuses.filter((s) => s !== status && s !== "cancelado").map((s) => (
        <ListItem key={s} label={`Mudar para ${statusLabels[s].toLowerCase()}`} onClick={() => onChange(s)} />
      ))}
      {!hideCancel && <><ListDivider /><ListItem icon="x" label="Cancelar pedido" onClick={() => onChange("cancelado")} /></>}
    </Dropdown>
  );
}

type Props = {
  order: CreditOrder;
  onVersion?: Options["onVersion"];
  /* O passo seguinte, quando não é o normal do estado. */
  next?: { to: OrderStatus; label: string };
  /* Cancelar um pedido criado: à vista na página dele, no menu dentro da lista. */
  showCancel?: boolean;
  className?: string;
};

/* O passo seguinte num toque, e um menu para ir para qualquer outro estado ou cancelar. */
export function StatusActions({ order, onVersion, next = nextStep[order.status], showCancel, className }: Props) {
  const { pending, change, putBack } = useStatusChange({ onVersion });
  const { status } = order;
  const number = orderNumber(order.reference);
  const cancelShown = status === "criado" && showCancel;

  if (status === "cancelado") {
    return (
      <div className={className}>
        <Button icon="refresh" aria-disabled={pending} onClick={() => putBack(order)}>Repor<span className="visually-hidden"> {number}</span></Button>
      </div>
    );
  }
  return (
    <div className={className}>
      {next && (
        <Button variant="fill" color="primary" aria-disabled={pending} onClick={() => change(order, next.to)}>
          {next.label}<span className="visually-hidden"> {number}</span>
        </Button>
      )}
      {cancelShown && <Button variant="ghost" aria-disabled={pending} onClick={() => change(order, "cancelado")}>Cancelar pedido<span className="visually-hidden"> {number}</span></Button>}
      <StatusMenu order={order} onChange={(to) => change(order, to)} hideCancel={cancelShown} />
    </div>
  );
}
