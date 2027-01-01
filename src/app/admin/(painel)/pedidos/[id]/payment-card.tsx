"use client";

import { useState, useTransition } from "react";
import { Button, Card, DataList, DataListItem, Field, Input, Segmented, Select, Text, toast } from "uizg";
import type { OrderView, PaymentPatch } from "@/db/orders";
import { paidByCredits } from "@/lib/credits";
import { fullDate, lisbonNow } from "@/lib/dates";
import { formatEuro, orderNumber } from "@/lib/format";
import { paymentLabels, type PaymentStatus } from "@/lib/orders";
import { setPayment } from "../actions";
import { attempt } from "../../attempt";
import styles from "../pedidos.module.css";
import css from "./pedido.module.css";
import { useEditMode } from "./use-edit-mode";

type Props = { order: OrderView; methods: { id: number; name: string; active: boolean }[]; onVersion: (previous: string, version: string) => void };
type Payment = { status: PaymentStatus; methodId: number | null; paidOn: string };

/* Grava à parte do formulário, e só os campos que mudaram. */
export function PaymentCard({ order, methods, onVersion }: Props) {
  const [pending, startTransition] = useTransition();
  const { editing, start, button, edit, close } = useEditMode<HTMLFormElement>();
  const current: Payment = { status: order.paymentStatus, methodId: order.paymentMethodId, paidOn: order.paidOn ?? "" };
  const [before, setBefore] = useState(current); // como estava ao abrir
  const [draft, setDraft] = useState(current);
  const set = (patch: Partial<Payment>) => setDraft((d) => ({ ...d, ...patch }));

  const cancelled = order.status === "cancelado";
  if (cancelled && !order.receivedCents) return null; // nada a cobrar nem a devolver
  if (paidByCredits(order)) return <Card title="Pagamento"><Text weight="medium">Pago com créditos</Text><Text size="sm" tone="muted">Não falta cobrar nada.</Text></Card>;

  const save = () => pending || startTransition(async () => {
    const patch: PaymentPatch = {
      ...(draft.status !== before.status && { status: draft.status }),
      ...(draft.methodId !== before.methodId && { methodId: draft.methodId }),
      ...(draft.status === "pago" && draft.paidOn && draft.paidOn !== before.paidOn && { paidOn: draft.paidOn }),
    };
    if (!Object.keys(patch).length) return close();
    const result = await attempt(() => setPayment(order.id, patch));
    if (result === undefined) return;
    if (!result) return void toast({ title: "Esse pagamento não é válido", color: "danger" });
    onVersion(result.previousVersion, result.version);
    close();
    toast({ title: `Pagamento de ${orderNumber(order.reference)} gravado`, color: "success" });
  });
  const method = methods.find((m) => m.id === current.methodId)?.name;
  return (
    <Card title="Pagamento">
      <div className={styles.stack}>
        <dl className={styles.totals}>
          {!cancelled && <><dt className={styles.grand}>Falta cobrar</dt><dd className={styles.grand}>{formatEuro(order.dueCents)}</dd></>}
          {order.receivedCents > 0 && <><dt>Já recebido</dt><dd>{formatEuro(order.receivedCents)}</dd></>}
        </dl>
        {!editing ? (
          <>
            <DataList>
              <DataListItem label="Estado">{paymentLabels[current.status]}</DataListItem>
              {method && <DataListItem label="Método">{method}</DataListItem>}
              {current.status === "pago" && current.paidOn && <DataListItem label="Pago em">{fullDate(current.paidOn)}</DataListItem>}
            </DataList>
            <div><Button ref={button} icon={current.status === "pago" ? "pencil" : "wallet"} onClick={() => { setBefore(current); setDraft(current); edit(); }}>{current.status === "pago" ? "Alterar pagamento" : "Registar pagamento"}</Button></div>
          </>
        ) : (
          <form ref={start} tabIndex={-1} aria-label="Alterar o pagamento" className={`${styles.stack} ${css.focus}`} onSubmit={(e) => { e.preventDefault(); save(); }}>
            <Segmented
              aria-label="Cobrança" block size="sm"
              items={[{ value: "por_combinar", label: "Por combinar" }, { value: "a_cobrar", label: "A cobrar", title: "A cobrar na entrega" }, { value: "pago", label: "Pago" }]}
              value={draft.status} onChange={(status) => set({ status: status as PaymentStatus, ...(status === "pago" && !draft.paidOn && { paidOn: lisbonNow().date }) })}
            />
            <Field label="Método">
              <Select value={draft.methodId ?? ""} onChange={(e) => set({ methodId: Number(e.target.value) || null })}
                options={[{ value: "", label: "Por indicar" }, ...methods.filter((m) => m.active || m.id === before.methodId).map((m) => ({ value: String(m.id), label: m.name, disabled: !m.active }))]} />
            </Field>
            {draft.status === "pago" && <Field label="Pago em"><Input type="date" required value={draft.paidOn} onChange={(e) => set({ paidOn: e.target.value })} /></Field>}
            <div className={styles.formFooter}>
              <Button type="submit" variant="fill" color="primary" aria-disabled={pending}>{pending ? "A gravar…" : "Gravar pagamento"}</Button>
              <Button aria-disabled={pending} onClick={() => pending || close()}>Cancelar<span className="visually-hidden"> o pagamento</span></Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}
