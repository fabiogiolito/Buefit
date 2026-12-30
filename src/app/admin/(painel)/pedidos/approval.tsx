"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Badge, Banner, Button, Choice, Field, Input, Modal, Text, toast, type ToastOptions } from "uizg";
import type { StatusResult } from "@/db/orders";
import { creditMessage } from "@/lib/credits";
import { formatDate, isDay, lisbonNow, shortDay } from "@/lib/dates";
import { formatEuro, orderNumber } from "@/lib/format";
import { SOON_TEXT } from "@/lib/notices";
import { menuDayWarning } from "@/lib/menu";
import { approvalDay, approvalDays, approvalWarning, placesText, statusLabels, type OrderStatus } from "@/lib/orders";
import css from "../components/admin.module.css";
import { run, toastError } from "../components/save";
import { MessageText, SecondMessage } from "./[id]/message-card";
import { approvalInfo, setStatus, type ApprovalInfo } from "./actions";
import { creditDetails, onApproval } from "./confirm-credits";
import type { OrderMessage } from "./message";

/* ---------- Notificações de um pedido ---------- */

/* Só a última mudança se anula pela notificação: várias empilhadas tapavam a lista no telemóvel. */
let lastToast = "";
export const announce = (options: ToastOptions) => {
  if (lastToast) toast.dismiss(lastToast);
  lastToast = toast(options);
};
export const announceConflict = (number: string, result: StatusResult & { ok: false }) => announce({
  title: `${number} já tinha sido alterado`,
  description: result.dayChanged ? "O dia de entrega é outro. Nada foi mudado." : result.current ? `Está agora como “${statusLabels[result.current]}”. Nada foi mudado.` : "O pedido não foi encontrado.",
  color: "warning",
});
type Changed = StatusResult & { ok: true };
export const changeDetails = ({ to, paymentStatus, credits, notice }: Changed) =>
  [notice && SOON_TEXT, creditMessage(credits), (to === "aprovado" || to === "em_preparacao") && paymentStatus === "por_combinar" && "Falta registar o método de pagamento."].filter(Boolean).join(" ") || undefined;

/* ---------- Abrir de qualquer sítio, como o confirm() ---------- */

type Request = {
  id: number; reference: string; to: "aprovado" | "em_preparacao";
  /* Avisa o formulário aberto da nova versão do pedido. Se o dia mudou não se chama: o formulário tem de o reler. */
  onVersion?: (previous: string, version: string) => void;
};
type State = { request: Request; turn: number; open: boolean } | null;
let state: State = null;
const listeners = new Set<() => void>();
const set = (next: State) => { state = next; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/* Aprovar passa sempre por aqui. Numa tarefa à parte, para um menu que se fecha devolver primeiro o foco. */
export const openApproval = (request: Request) => void setTimeout(() => { if (!state?.open) set({ request, turn: (state?.turn ?? 0) + 1, open: true }); });
const close = () => state && set({ ...state, open: false });

/* Uma só, em admin-shell.tsx: dentro da linha do pedido desaparecia com ela ao aprovar. */
export function Approver() {
  const current = useSyncExternalStore(subscribe, () => state, () => null);
  return current && <Approval key={current.turn} request={current.request} open={current.open} />;
}

/* ---------- A janela ---------- */

const ask = <T,>(work: () => Promise<T>) => run(async () => ({ ok: true as const, data: await work() }));
const waits = (status: OrderStatus) => status === "criado" || status === "recebido";

/* Repõe o estado, os créditos e o dia. */
async function undo({ id, onVersion }: Request, { from, to, day }: Changed) {
  const reply = await ask(() => setStatus(id, to, from, day && { from: day.to, to: day.from }));
  if (reply.ok && reply.data.ok && day?.from === day?.to) onVersion?.(reply.data.previousVersion, reply.data.version);
  return reply;
}
const announceUndone = (number: string, result: Changed) => announce({ title: `${number}: ${statusLabels[result.to]}`, description: changeDetails(result), color: "success" });

function Approval({ request, open }: { request: Request; open: boolean }) {
  const { id, reference, to, onVersion } = request;
  const number = orderNumber(reference);
  const [info, setInfo] = useState<ApprovalInfo | null>(null);
  const [date, setDate] = useState("");
  const [other, setOther] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dateError, setDateError] = useState(false);
  const [done, setDone] = useState<{ result: Changed; message: OrderMessage } | null>(null);
  const [stuck, setStuck] = useState(false); // "Anular" encontrou o pedido já mudado
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const title = useRef<HTMLSpanElement>(null);
  const dialog = () => title.current?.closest("dialog");

  /* Com um pedido em curso, um segundo toque não faz nada. */
  const work = async (job: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    await job().finally(() => { working.current = false; setBusy(false); });
  };
  const load = async () => {
    const reply = await ask(() => approvalInfo(id));
    if (!reply.ok || !reply.data) {
      setError(reply.ok ? "O pedido não foi encontrado." : "Não foi possível ler o pedido. Verifica a ligação e tenta outra vez.");
      return null;
    }
    setInfo(reply.data);
    setDate(reply.data.deliveryDate);
    setOther(false);
    setDateError(false);
    return reply.data;
  };
  const start = useRef(() => work(async () => { await load(); }));
  useEffect(() => { start.current(); }, []);

  /* O foco começa no título, e volta lá quando o passo muda. */
  useEffect(() => { if (open) title.current?.focus(); }, [open, done]);
  /* Ao fechar volta a quem abriu; se já não existir, vai para o título da página. */
  useEffect(() => {
    if (open) return;
    const frame = requestAnimationFrame(() => {
      // Sem quem a abriu, o browser deixa o foco na janela já fechada.
      if (document.activeElement !== document.body && !dialog()?.contains(document.activeElement)) return;
      const heading = [...document.querySelectorAll<HTMLElement>("h1")].find((h) => h.checkVisibility());
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);
  useEffect(() => {
    const element = dialog();
    const stop = (e: KeyboardEvent) => { if (e.key === "Escape" && working.current) e.preventDefault(); };
    element?.addEventListener("keydown", stop);
    return () => element?.removeEventListener("keydown", stop);
  }, []);

  const announceDone = (result: Changed) => announce({
    title: `${number}: ${statusLabels[result.to]}`, description: changeDetails(result), color: "success", duration: 8000,
    actions: (dismiss) => <Button size="sm" onClick={async () => {
      dismiss();
      const reply = await undo(request, result);
      if (!reply.ok) toastError(reply.error);
      else if (!reply.data.ok) announceConflict(number, reply.data);
      else announceUndone(number, reply.data);
    }}>Anular</Button>,
  });
  const dismiss = () => {
    if (!open) return; // o <dialog> avisa outra vez depois de fechar
    if (working.current) { // o "retroceder" do Android fecha sem perguntar
      const element = dialog();
      if (element && !element.open) element.showModal();
      return;
    }
    close();
    if (done && !stuck) announceDone(done.result);
  };

  const submit = () => work(async () => {
    if (!info) return;
    if (!isDay(date)) {
      setDateError(true);
      dialog()?.querySelector<HTMLInputElement>("input[type=date]")?.focus();
      return;
    }
    setNotice(null);
    const reply = await ask(() => setStatus(id, info.status, to, { from: info.deliveryDate, to: date }));
    if (!reply.ok) return setError(reply.error);
    const result = reply.data;
    if (!result.ok) {
      const now = await load();
      if (now) setNotice(`${now.status !== info.status ? `O pedido passou entretanto a “${statusLabels[now.status]}”.` : `O dia de entrega mudou entretanto para ${formatDate(now.deliveryDate)}.`} Nada foi gravado.${waits(now.status) ? " Confirma outra vez." : ""}`);
      title.current?.focus();
      return;
    }
    if (date === info.deliveryDate) onVersion?.(result.previousVersion, result.version);
    if (result.message) return setDone({ result, message: result.message });
    close();
    announceDone(result);
  });
  const revert = () => done && work(async () => {
    const reply = await undo(request, done.result);
    if (!reply.ok) return setError(reply.error);
    if (!reply.data.ok) {
      setStuck(true);
      await load();
      title.current?.focus();
      return;
    }
    close();
    announceUndone(number, reply.data);
  });

  const heading = (text: string) => <span ref={title} tabIndex={-1} style={{ outline: "none" }}>{text}</span>;
  const failed = error && <Banner color="danger" title={error} />;

  if (done) {
    const details = changeDetails({ ...done.result, notice: false });
    const day = formatDate(done.result.day?.to ?? date);
    const message = stuck && info ? info.message : done.message;
    const notified = done.result.notice && !!message; // com o pedido já anulado por outra pessoa, o aviso não sai
    return (
      <Modal open={open} onClose={dismiss} hideClose title={heading(stuck ? `Pedido ${number}` : `${to === "aprovado" ? "Pedido aprovado" : "Pedido em preparação"} para ${day}`)}
        footer={<>{!stuck && <Button aria-disabled={busy} onClick={revert}>{busy ? "A anular…" : "Anular"}</Button>}<Button variant="fill" color="primary" aria-disabled={busy} onClick={dismiss}>Fechar</Button></>}>
        <div className={css.stack}>
          {failed}
          {stuck
            ? <Banner color="warning" title="Nada foi anulado, porque o pedido mudou entretanto" description={info ? `Está agora como “${statusLabels[info.status]}”, com entrega ${formatDate(info.deliveryDate)}.` : undefined} />
            : details && <Text>{details}</Text>}
          {notified && <Banner color="success" title={SOON_TEXT} description={stuck ? undefined : "Se anulares antes disso, não recebe nada."} />}
          {message && (notified ? <SecondMessage message={message} /> : <MessageText message={message} />)}
        </div>
      </Modal>
    );
  }

  const credits = info && onApproval(info);
  const label = to === "aprovado" ? "Aprovar" : "Passar a em preparação";
  const ready = info && waits(info.status);
  const today = info?.days[0]?.date ?? lisbonNow().date;
  const warnings = ready && isDay(date) ? [approvalWarning(date, info.days, info.deliveryDate), menuDayWarning(date, info.menus)].filter(Boolean) : [];
  const places = ready && other && isDay(date) ? placesText(approvalDay(date, info.days, info.deliveryDate)) : null;
  return (
    <Modal open={open} onClose={dismiss} hideClose title={heading(`Aprovar ${number}`)} description={info ? info.erased ? "Cliente apagado" : info.name || "Sem nome" : undefined}
      footer={
        <>
          <Button variant="ghost" aria-disabled={busy} onClick={dismiss}>{info && !ready ? "Fechar" : "Cancelar"}</Button>
          {ready && <Button type="submit" form="aprovar" variant="fill" color="primary" aria-disabled={busy}>{busy ? "A gravar…" : credits!.creditCents ? `${label} e descontar ${formatEuro(credits!.creditCents)}` : label}</Button>}
          {!info && error && <Button onClick={() => start.current()}>Tentar de novo</Button>}
        </>
      }>
      <form id="aprovar" noValidate className={css.stack} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {failed}
        {!info && !error && <Text role="status" tone="muted">A carregar…</Text>}
        {(notice || (info && !ready)) && (
          <Banner color="warning" title={notice ?? `O pedido está agora como “${statusLabels[info!.status]}”. Nada foi mudado.`} description={info && !ready ? `Entrega: ${formatDate(info.deliveryDate)}.` : undefined} />
        )}
        {ready && (
          <>
            <fieldset className={`${css.fields} ${css.tight}`}>
              <legend style={{ padding: 0, marginBottom: "var(--space-2)" }}>Dia de entrega</legend>
              {approvalDays(info.days, info.deliveryDate).map((day) => (
                <Choice key={day.date} type="radio" name="dia-de-entrega" title={shortDay(day.date, today)} description={placesText(day) ?? undefined}
                  trailing={day.own && <Badge variant="flat" color="primary">{info.fromShop ? "Pedido pelo cliente" : "Dia do pedido"}</Badge>}
                  checked={!other && date === day.date} onChange={() => { setOther(false); setDate(day.date); setDateError(false); }} />
              ))}
              <Choice type="radio" name="dia-de-entrega" title="Outra data" checked={other} onChange={() => { setOther(true); setDate(""); }} />
            </fieldset>
            {other && (
              <Field label="Data" error={dateError} hint={dateError ? "Escolhe o dia de entrega." : places ?? undefined}>
                <Input type="date" value={date} onChange={(e) => { setDate(e.target.value); setDateError(false); }} />
              </Field>
            )}
            <div role="status">{warnings.length > 0 && <Banner color="warning" title={warnings.join(" ")} description="Podes aprovar na mesma." />}</div>
            {info.missedPercent > 0 && (
              <Banner color="warning" title={`Este número tem ${info.missedPercent}% de desconto.`} description="O pedido foi feito sem confirmar o cliente."
                actionsPosition="bottom" actions={<Button href={`/admin/pedidos/${id}`} onClick={dismiss}>Abrir o pedido</Button>} />
            )}
            {credits!.creditCents > 0 && <Banner color={info.phoneVerified ? "primary" : "warning"} title={`Descontar ${formatEuro(credits!.creditCents)} de créditos`} description={creditDetails(info)} />}
          </>
        )}
      </form>
    </Modal>
  );
}
