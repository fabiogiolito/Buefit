"use client";

import { useOptimistic, useTransition } from "react";
import { Card, Field, Input, Segmented, Select, Text, toast } from "uizg";
import type { OrderView, PaymentPatch } from "@/db/orders";
import { paidByCredits } from "@/lib/credits";
import { formatEuro, orderNumber } from "@/lib/format";
import type { PaymentStatus } from "@/lib/orders";
import { setPayment } from "../actions";
import { attempt } from "../../attempt";
import styles from "../pedidos.module.css";

type Props = { order: OrderView; methods: { id: number; name: string; active: boolean }[]; onVersion: (previous: string, version: string) => void };

/* Grava logo, à parte do formulário, e só o campo que mudou. */
export function PaymentCard({ order, methods, onVersion }: Props) {
  const [, startTransition] = useTransition();
  const [payment, setOptimistic] = useOptimistic({ status: order.paymentStatus, methodId: order.paymentMethodId, paidOn: order.paidOn ?? "" });
  const change = (patch: PaymentPatch) => startTransition(async () => {
    setOptimistic({ ...payment, ...patch, methodId: patch.methodId === undefined ? payment.methodId : patch.methodId });
    const result = await attempt(() => setPayment(order.id, patch));
    if (result === undefined) return;
    if (!result) return void toast({ title: "Esse pagamento não é válido", color: "danger" });
    onVersion(result.previousVersion, result.version);
    toast({ title: `Pagamento de ${orderNumber(order.reference)} gravado`, color: "success" });
  });

  if (paidByCredits(order)) return <Card title="Pagamento"><Text weight="medium">Pago com créditos</Text><Text size="sm" tone="muted">Não falta cobrar nada.</Text></Card>;
  return (
    <Card title="Pagamento">
      <div className={styles.stack}>
        <dl className={styles.totals}>
          <dt className={styles.grand}>Falta cobrar</dt><dd className={styles.grand}>{formatEuro(order.dueCents)}</dd>
          {order.receivedCents > 0 && <><dt>Já recebido</dt><dd>{formatEuro(order.receivedCents)}</dd></>}
        </dl>
        <Segmented
          aria-label="Cobrança" block
          items={[{ value: "por_combinar", label: "Por combinar" }, { value: "a_cobrar", label: "A cobrar", title: "A cobrar na entrega" }, { value: "pago", label: "Pago" }]}
          value={payment.status} onChange={(status) => status !== payment.status && change({ status: status as PaymentStatus })}
        />
        <Field label="Método">
          <Select value={payment.methodId ?? ""} onChange={(e) => change({ methodId: Number(e.target.value) || null })}
            options={[{ value: "", label: "Por indicar" }, ...methods.filter((m) => m.active || m.id === order.paymentMethodId).map((m) => ({ value: String(m.id), label: m.name, disabled: !m.active }))]} />
        </Field>
        {payment.status === "pago" && (
          <Field label="Pago em">
            <Input key={payment.paidOn} type="date" defaultValue={payment.paidOn} onBlur={(e) => { if (e.target.value && e.target.value !== payment.paidOn) change({ paidOn: e.target.value }); }} />
          </Field>
        )}
      </div>
    </Card>
  );
}
