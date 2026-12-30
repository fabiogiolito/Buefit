"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Badge, Banner, Button, Dropdown, ListItem, Text, toast, ToggleButton } from "uizg";
import type { PaymentPatch } from "@/db/orders";
import { creditMessage, moneyDetail, paidByCredits } from "@/lib/credits";
import { formatEuro, orderNumber } from "@/lib/format";
import { noticeError, noticeLabels, SOON_TEXT } from "@/lib/notices";
import type { Result } from "@/server/admin";
import { run } from "../../components/save";
import { setPayment } from "../../pedidos/actions";
import { openApproval } from "../../pedidos/approval";
import { WhatsAppButton } from "../../pedidos/badges";
import { confirmCredits, onApproval } from "../../pedidos/confirm-credits";
import { changeDelivered, changeDispatched, collect, forgetReminder } from "../actions";
import styles from "../agenda.module.css";
import type { Delivery, Method } from "./day-route";

const external = { target: "_blank", rel: "noopener noreferrer" };

/* A partir de uma notificação: o cartão pode já ter mudado de sítio, por isso o erro também é uma notificação. */
type Reverse = () => Promise<Result<string | undefined>>; // devolve o que acrescentar à notificação
async function undo(number: string, work: Reverse) {
  const result = await run(work);
  if (result.ok) return void toast({ title: `${number}: desfeito`, description: result.data, color: "success" });
  toast({
    title: `${number}: não foi desfeito`, description: result.error, color: "danger", mode: "permanent",
    actions: (dismiss) => <Button size="sm" onClick={() => { dismiss(); undo(number, work); }}>Tentar de novo</Button>,
  });
}
export const done = (number: string, title: string, reverse?: Reverse, description?: string) => toast({
  title: `${number} ${title}`, description, color: "success", duration: 8000,
  actions: reverse && ((dismiss) => <Button size="sm" onClick={() => { dismiss(); undo(number, reverse); }}>Desfazer</Button>),
});
const redeliver = (id: number, delivered: boolean): Reverse => async () => {
  const result = await changeDelivered(id, delivered);
  return result.ok ? { ok: true, data: result.data && creditMessage(result.data) } : result;
};
/* Desfaz o "a caminho". Uma mensagem que já saiu não se retira. */
export const recall = (ids: number[], date: string): Reverse => async () => {
  const result = await changeDispatched(ids, date, false);
  if (!result.ok) return result;
  const { notified } = result.data;
  return { ok: true, data: !notified ? undefined : ids.length === 1 ? "O cliente já tinha sido avisado." : notified === 1 ? "1 cliente já tinha sido avisado." : `${notified} clientes já tinham sido avisados.` };
};
const payment = async (id: number, patch: PaymentPatch): Promise<Result> =>
  (await setPayment(id, patch)) ? { ok: true, data: undefined } : { ok: false, error: "Esse pagamento já não é válido. Abre o pedido para o corrigir." };

/* Cobrar antes de aprovar deixava os créditos por usar. */
export const wantsCredits = (d: Delivery) => onApproval(d).creditCents > d.creditCents;

type Props = { date: string; delivery: Delivery; methods: Method[]; large: boolean; place: number; onChanged: () => void };

export function DeliveryCard({ date, delivery: d, methods, large, place, onChanged }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"entregue" | "cobrado" | "lembrete" | "a caminho" | null>(null);
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);
  const article = useRef<HTMLElement>(null);
  const number = orderNumber(d.reference);
  const delivered = d.status === "entregue";
  const paid = d.paymentStatus === "pago";
  const covered = paidByCredits(d);

  /* O cartão só muda depois de o servidor confirmar: sem rede nunca parece gravado. */
  const act = <T,>(what: typeof busy, work: () => Promise<Result<T>>, after: (data: T) => void) => {
    if (pending) return;
    setBusy(what);
    setError(null);
    startTransition(async () => {
      const result = await run(work);
      if (!result.ok) return startTransition(() => setError({ message: result.error, retry: () => act(what, work, after) }));
      onChanged();
      after(result.data);
    });
  };
  const deliver = async () => {
    if (pending || (!delivered && !(await confirmCredits(d)))) return;
    act("entregue", () => changeDelivered(d.id, !delivered), (credits) => done(number, delivered ? "voltou à rota" : "entregue", redeliver(d.id, delivered), credits && creditMessage(credits)));
  };
  const dispatch = () => act("a caminho", () => changeDispatched([d.id], date, true), ({ notices }) => {
    article.current?.focus({ preventScroll: true }); // o botão desaparece
    done(number, "a caminho", recall([d.id], date), notices ? SOON_TEXT : undefined);
  });
  const charge = (methodId: number | null) => act("cobrado", () => collect(d.id, methodId), (previous) =>
    done(number, "cobrado", previous ? () => payment(d.id, { status: previous.status, receivedCents: previous.receivedCents, ...(!previous.hadMethod && { methodId: null }) }) : undefined));
  const uncharge = () => act("cobrado", () => payment(d.id, { status: "a_cobrar" }), () => done(number, "por cobrar", () => payment(d.id, { status: "pago", ...(d.paidOn && { paidOn: d.paidOn }) })));

  /* A ligação abre o WhatsApp; o registo segue à parte, com keepalive, porque o telemóvel muda logo de aplicação. */
  const record = async () => {
    try {
      const response = await fetch("/admin/agenda/lembrete", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ id: d.id }) });
      if (!response.ok) throw new Error();
      router.refresh();
    } catch {
      toast({
        title: `O lembrete de ${number} não ficou registado`, description: "Se enviaste a mensagem, regista outra vez.", color: "danger", mode: "permanent",
        actions: (dismiss) => <Button size="sm" onClick={() => { dismiss(); record(); }}>Tentar de novo</Button>,
      });
    }
  };

  const collectLabel = pending && busy === "cobrado" ? "A gravar…" : "Cobrado";
  const detail = moneyDetail(d);
  const size = large ? "lg" : "md";
  return (
    <article ref={article} tabIndex={-1} className={styles.card} data-large={large || undefined} data-done={delivered || undefined} aria-label={`${number}, ${d.name}`} aria-busy={pending}>
      <div className={styles.who}>
        <Link href={`/admin/pedidos/${d.id}`}><span className={styles.place}>{place}.</span> {number} {d.name}</Link>
        {delivered && <Badge color="success" variant="flat" icon="checkCheck">Entregue</Badge>}
      </div>
      <div className={styles.details}>
        {d.address ? <Text>{d.address}{large && `, ${d.zoneName}`}</Text> : !d.phone ? <Text tone="muted">Morada apagada</Text> : <Text className={styles.warn}>Sem morada. <Link href={`/admin/pedidos/${d.id}`} className={styles.link}>Completar no pedido</Link></Text>}
        <Text size={large ? undefined : "sm"} tone="muted">{d.summary}</Text>
        {d.notes && <Text size={large ? undefined : "sm"} className={styles.note}>{d.notes}</Text>}
        {d.internalNotes && <Text size={large ? undefined : "sm"} className={styles.note}>Equipa: {d.internalNotes}</Text>}
        <Text weight="bold" numeric>
          {covered ? "Pago com créditos" : paid ? `Pago${d.methodName ? ` · ${d.methodName}` : ""}` : d.paymentStatus === "a_cobrar" ? `A cobrar ${formatEuro(d.dueCents)}${d.methodName ? ` · ${d.methodName}` : ""}` : `${formatEuro(d.dueCents)} · pagamento por combinar`}
        </Text>
        {detail && <Text size={large ? undefined : "sm"} tone="muted" numeric>Total {formatEuro(d.totalCents)} · {detail}</Text>}
        {wantsCredits(d) && <Text size={large ? undefined : "sm"} className={styles.warn}>Quer usar créditos: aprova o pedido antes de cobrar</Text>}
        {d.dispatched && !delivered && <Text size={large ? undefined : "sm"} weight="medium">{d.dispatched}</Text>}
        {d.notice && (d.dispatched || d.notice.state === "enviado" || d.notice.state === "entregue") && (
          <Text size={large ? undefined : "sm"} tone={d.notice.state === "falhou" ? undefined : "muted"} className={d.notice.state === "falhou" ? styles.warn : undefined}>
            Aviso “a caminho”: {noticeLabels[d.notice.state].toLowerCase()}{d.notice.state === "falhou" && `. ${noticeError(d.notice.error)}.`}
          </Text>
        )}
      </div>
      {d.phone && <div className={styles.contact}>
        <Button icon="phone" href={`tel:${d.phone}`} aria-label={`Ligar a ${d.name}`}>Ligar</Button>
        <WhatsAppButton phone={d.phone} aria-label={`WhatsApp de ${d.name} (abre num separador novo)`}>WhatsApp</WhatsAppButton>
        {d.mapUrl && <Button icon="mapPin" href={d.mapUrl} aria-label={`Mapa da morada de ${d.name} (abre num separador novo)`} {...external}>Mapa</Button>}
      </div>}
      {(d.reminderUrl || d.reminder) && (
        <div className={styles.reminder}>
          {d.reminder && <Text size="sm" tone="muted">{d.reminder}</Text>}
          {d.reminderUrl && <Button size={size} icon="send" href={d.reminderUrl} {...external} onClick={record}>{d.reminder ? "Enviar outra vez" : "Enviar lembrete"}<span className="visually-hidden"> a {d.name} (abre o WhatsApp)</span></Button>}
          {d.reminder && d.reminderUrl && <Button size={size} variant="ghost" aria-disabled={pending} onClick={() => act("lembrete", () => forgetReminder(d.id), () => {})}>Não enviei<span className="visually-hidden"> o lembrete a {d.name}</span></Button>}
        </div>
      )}
      <div className={styles.steps}>
        {d.status === "recebido" && <Button size={size} variant="fill" color="primary" aria-disabled={pending} onClick={() => pending || openApproval({ id: d.id, reference: d.reference, to: "aprovado" })}>Aprovar<span className="visually-hidden"> {number}</span></Button>}
        {d.canDispatch && <Button size={size} icon="truck" aria-disabled={pending} onClick={dispatch}>{pending && busy === "a caminho" ? "A gravar…" : "A caminho"}<span className="visually-hidden"> {number}</span></Button>}
        <ToggleButton size={size} variant={delivered ? "fill" : "outline"} color="primary" icon="check" pressed={delivered} aria-disabled={pending} onPressedChange={deliver}>
          {pending && busy === "entregue" ? "A gravar…" : "Entregue"}<span className="visually-hidden"> {number}</span>
        </ToggleButton>
        {covered ? null : paid || d.hasMethod ? (
          <ToggleButton size={size} variant={paid ? "fill" : "outline"} color="primary" icon="banknote" pressed={paid} aria-disabled={pending} onPressedChange={() => (paid ? uncharge() : charge(null))}>
            {collectLabel}<span className="visually-hidden"> {number}</span>
          </ToggleButton>
        ) : (
          <Dropdown size={size} variant="outline" color="primary" icon="banknote" menuSize="md" label={<>{collectLabel}<span className="visually-hidden"> {number}, escolher método</span></>}>
            {methods.length ? methods.map((m) => <ListItem key={m.id} label={m.name} onClick={() => charge(m.id)} />) : <ListItem label="Sem métodos ativos. Cria um em Loja." disabled />}
          </Dropdown>
        )}
      </div>
      {error && <div className={styles.failed}><Banner color="danger" title={error.message} actions={<Button size="sm" onClick={error.retry}>Tentar de novo</Button>} /></div>}
    </article>
  );
}
