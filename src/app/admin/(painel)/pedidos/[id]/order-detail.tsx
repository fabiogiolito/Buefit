"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button, Collapsible, CopyButton, Text } from "uizg";
import type { OrderView } from "@/db/orders";
import { formatDateTime } from "@/lib/dates";
import { orderNumber } from "@/lib/format";
import { isNotified } from "@/lib/notices";
import { statusLabels } from "@/lib/orders";
import { PaymentBadge, PhoneBadge, StatusBadge, WhatsAppButton } from "../badges";
import type { OrderMessage } from "../message";
import type { FormOptions } from "../options";
import { OrderForm } from "../order-form";
import styles from "../pedidos.module.css";
import { StatusActions } from "../status-actions";
import { CreditsCard } from "./credits-card";
import { MessageCard } from "./message-card";
import { NoticesCard } from "./notices-card";
import { OrderSteps, stepAfter } from "./order-steps";
import { OrderSummary } from "./order-summary";
import { PaymentCard } from "./payment-card";
import css from "./pedido.module.css";
import { useEditMode } from "./use-edit-mode";

type Props = { order: OrderView; options: FormOptions; methods: { id: number; name: string; active: boolean }[]; publicUrl: string; asked: boolean; message: OrderMessage | null; live: boolean }; // live: os avisos saem mesmo, não são simulados

/* `order` chega fresco a cada mudança, e é o que se lê. O formulário trabalha sobre `base`, o pedido como estava quando
   foi aberto ou gravado, e só passa para o novo se não tiver nada por gravar (ver OrderForm). */
export function OrderDetail({ order, options, methods, publicUrl, asked, message, live }: Props) {
  const router = useRouter();
  const [base, setBase] = useState(order);
  const [version, setVersion] = useState(order.version);
  const { editing, start, button, edit, close } = useEditMode<HTMLHeadingElement>();
  /* Mudar o estado ou o pagamento aqui não é um conflito com o formulário aberto, se ninguém mexeu no meio. */
  const onVersion = useCallback((previous: string, next: string) => setVersion((v) => (v === previous ? next : v)), []);
  const onSaved = useCallback((saved: OrderView) => { setBase(saved); setVersion(saved.version); }, []);
  const latest = base.version > order.version ? base : order; // depois de gravar, a página ainda traz o antigo por instantes

  /* Quem volta a este separador vê o que outra pessoa mudou entretanto. */
  useEffect(() => {
    const read = () => router.refresh();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [router]);

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Text size="title" as="h1">Pedido {orderNumber(order.reference)}</Text>
        <StatusBadge status={order.status} />
        {(order.status !== "cancelado" || order.receivedCents > 0) && <PaymentBadge status={order.paymentStatus} />}
        <PhoneBadge verified={order.phoneVerified} asked={asked} />
      </div>
      <OrderSteps order={order} onVersion={onVersion} />
      {!order.erased && (
        <div className={styles.headActions}>
          <WhatsAppButton phone={order.phone}>Abrir WhatsApp</WhatsAppButton>
          <CopyButton value={publicUrl} copiedLabel="Link copiado">Copiar link</CopyButton>
        </div>
      )}
      <div className={styles.columns}>
        <div className={styles.form}>
          <div className={css.section}>
            <h2 ref={start} tabIndex={-1} className={css.focus}>{editing ? "Editar o pedido" : "O pedido"}</h2>
            {editing ? <Text size="sm" tone="muted">Nada muda até gravares.</Text>
              : <Button ref={button} icon="pencil" onClick={() => { onSaved(latest); edit(); }}>Editar pedido</Button>}
          </div>
          {editing
            ? <OrderForm key={base.version} order={base} fresh={order} version={version} options={options} onSaved={onSaved} onClose={close} />
            : <OrderSummary order={latest} />}
        </div>
        <div className={styles.side}>
          {message && <MessageCard message={message} notified={live && order.notices.list.some((n) => n.kind === "confirmado" && isNotified(n.state))} />}
          <NoticesCard order={order} />
          <CreditsCard order={order} onVersion={onVersion} />
          <PaymentCard order={order} methods={methods} onVersion={onVersion} />
        </div>
      </div>
      <Collapsible variant="panel" title="Histórico">
        <ol className={styles.history}>
          {order.history.map((h) => (
            <li key={h.id}>
              <Text weight="medium">{h.from ? `${statusLabels[h.from]} → ${statusLabels[h.to]}` : `Pedido ${statusLabels[h.to].toLowerCase()}`}</Text>
              <Text size="sm" tone="muted">{formatDateTime(h.at)} · {h.by ?? "Loja"}</Text>
            </li>
          ))}
        </ol>
      </Collapsible>
      <div className={styles.bar} role="group" aria-label="Estado do pedido">
        <StatusBadge status={order.status} />
        <StatusActions order={order} next={stepAfter(order)} onVersion={onVersion} className={styles.status} />
      </div>
    </div>
  );
}
