"use client";

import { useState, useTransition } from "react";
import { Banner, Button, Card, Checkbox, DataList, Text, toast } from "uizg";
import type { OrderView } from "@/db/orders";
import { creditMessage, isConfirmed } from "@/lib/credits";
import { formatEuro, orderNumber } from "@/lib/format";
import { attempt } from "../../attempt";
import { setCredits } from "../actions";
import { onApproval, phoneWarning } from "../confirm-credits";
import styles from "../pedidos.module.css";
import css from "./pedido.module.css";
import { useEditMode } from "./use-edit-mode";

/* Grava à parte do formulário, como o PaymentCard. */
export function CreditsCard({ order, onVersion }: { order: OrderView; onVersion: (previous: string, version: string) => void }) {
  const [pending, startTransition] = useTransition();
  const [on, setOn] = useState(order.useCredits);
  const { editing, start, button, edit, close } = useEditMode<HTMLFormElement>();
  const { balanceCents, creditCents, dueCents, erased } = order;
  const confirmed = isConfirmed(order.status);
  const cancelled = order.status === "cancelado";
  if (!creditCents && (cancelled || erased || (!balanceCents && !order.useCredits))) return null;

  const change = (use: boolean) => pending || startTransition(async () => {
    const result = await attempt(() => setCredits(order.id, use));
    if (result === undefined) return;
    if (!result) return void toast({ title: "Já não é possível mudar os créditos deste pedido", color: "danger" });
    onVersion(result.previousVersion, result.version);
    close();
    toast({ title: `Créditos de ${orderNumber(order.reference)} ${use ? "ligados" : "desligados"}`, description: creditMessage(result.credits), color: "success" });
  });

  const next = onApproval(order);
  return (
    <Card title="Créditos">
      <div className={styles.stack}>
        {erased
          ? <Text size="sm" tone="muted">O cliente foi apagado, por isso estes créditos já não voltam a nenhum saldo.</Text>
          : !editing && (
            <DataList items={[{ label: "Neste pedido", value: order.useCredits ? "Usa os créditos" : "Não usa créditos" }, { label: "Saldo do cliente", value: formatEuro(balanceCents) }]} />
          )}
        {confirmed || erased ? creditCents > 0 && (
          <dl className={styles.totals}>
            <dt>Descontado neste pedido</dt><dd>{formatEuro(creditCents)}</dd>
            {!cancelled && <><dt>Falta cobrar</dt><dd>{formatEuro(dueCents)}</dd></>}
          </dl>
        ) : order.useCredits && (!next.creditCents ? <Text size="sm">{dueCents ? "O cliente quer usar créditos, mas não tem saldo." : "O cliente quer usar créditos, mas o pedido já está pago: não se desconta nada."}</Text> : (
          <>
            <Text size="sm">O cliente quer usar créditos. Descontam-se ao confirmar.</Text>
            <dl className={styles.totals}>
              <dt>A descontar</dt><dd>{formatEuro(next.creditCents)}</dd>
              <dt>Fica por cobrar</dt><dd>{formatEuro(next.dueCents)}</dd>
            </dl>
            <Banner color={order.phoneVerified ? "success" : "warning"} title={phoneWarning(order)} />
          </>
        ))}
        {!erased && (!editing ? <div><Button ref={button} icon="pencil" onClick={() => { setOn(order.useCredits); edit(); }}>Alterar créditos</Button></div> : (
          <form ref={start} tabIndex={-1} aria-label="Alterar os créditos" className={`${styles.stack} ${css.focus}`} onSubmit={(e) => { e.preventDefault(); if (on === order.useCredits) close(); else change(on); }}>
            <Checkbox checked={on} onChange={(e) => setOn(e.target.checked)} label="Usar os créditos do cliente" description={`Saldo: ${formatEuro(balanceCents)}`} />
            {on && confirmed && order.useCredits && dueCents > 0 && balanceCents > 0 && (
              <Button icon="plus" aria-disabled={pending} onClick={() => change(true)}>Usar mais créditos ({formatEuro(Math.min(dueCents, balanceCents))})</Button>
            )}
            <div className={styles.formFooter}>
              <Button type="submit" variant="fill" color="primary" aria-disabled={pending}>{pending ? "A gravar…" : "Gravar créditos"}</Button>
              <Button aria-disabled={pending} onClick={() => pending || close()}>Cancelar<span className="visually-hidden"> os créditos</span></Button>
            </div>
          </form>
        ))}
      </div>
    </Card>
  );
}
