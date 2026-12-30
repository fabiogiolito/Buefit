"use client";

import { useOptimistic, useTransition } from "react";
import { Banner, Button, Card, Switch, Text, toast } from "uizg";
import type { OrderView } from "@/db/orders";
import { creditMessage, isConfirmed } from "@/lib/credits";
import { formatEuro, orderNumber } from "@/lib/format";
import { attempt } from "../../attempt";
import { setCredits } from "../actions";
import { onApproval, phoneWarning } from "../confirm-credits";
import styles from "../pedidos.module.css";

/* Grava logo, à parte do formulário, como o PaymentCard. */
export function CreditsCard({ order, onVersion }: { order: OrderView; onVersion: (previous: string, version: string) => void }) {
  const [pending, startTransition] = useTransition();
  const [on, setOn] = useOptimistic(order.useCredits);
  const { balanceCents, creditCents, dueCents, erased } = order;
  const confirmed = isConfirmed(order.status);
  if (!creditCents && (erased || (!balanceCents && !order.useCredits))) return null;

  const change = (use: boolean) => pending || startTransition(async () => {
    setOn(use);
    const result = await attempt(() => setCredits(order.id, use));
    if (result === undefined) return;
    if (!result) return void toast({ title: "Já não é possível mudar os créditos deste pedido", color: "danger" });
    onVersion(result.previousVersion, result.version);
    toast({ title: `Créditos de ${orderNumber(order.reference)} ${use ? "ligados" : "desligados"}`, description: creditMessage(result.credits), color: "success" });
  });

  const next = onApproval(order);
  return (
    <Card title="Créditos">
      <div className={styles.stack}>
        {erased
          ? <Text size="sm" tone="muted">O cliente foi apagado, por isso estes créditos já não voltam a nenhum saldo.</Text>
          : <Switch checked={on} aria-disabled={pending} onChange={(e) => change(e.target.checked)} label="Usar os créditos do cliente" description={`Saldo: ${formatEuro(balanceCents)}`} />}
        {confirmed || erased ? creditCents > 0 && (
          <dl className={styles.totals}>
            <dt>Descontado neste pedido</dt><dd>{formatEuro(creditCents)}</dd>
            <dt>Falta cobrar</dt><dd>{formatEuro(dueCents)}</dd>
          </dl>
        ) : order.useCredits && (!next.creditCents ? <Text size="sm">{dueCents ? "O cliente quer usar créditos, mas não tem saldo." : "O cliente quer usar créditos, mas o pedido já está pago: não se desconta nada."}</Text> : (
          <>
            <Text size="sm">O cliente quer usar créditos. Descontam-se ao aprovar.</Text>
            <dl className={styles.totals}>
              <dt>A descontar</dt><dd>{formatEuro(next.creditCents)}</dd>
              <dt>Fica por cobrar</dt><dd>{formatEuro(next.dueCents)}</dd>
            </dl>
            <Banner color={order.phoneVerified ? "success" : "warning"} title={phoneWarning(order)} />
          </>
        ))}
        {confirmed && order.useCredits && dueCents > 0 && balanceCents > 0 && (
          <Button icon="plus" aria-disabled={pending} onClick={() => change(true)}>Usar mais créditos ({formatEuro(Math.min(dueCents, balanceCents))})</Button>
        )}
      </div>
    </Card>
  );
}
