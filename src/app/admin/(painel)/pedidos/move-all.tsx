"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Banner, Button, Modal, Text } from "uizg";
import { formatEuro, orderNumber } from "@/lib/format";
import { statusLabels, type OrderStatus } from "@/lib/orders";
import type { Move } from "@/server/move-orders";
import css from "../components/admin.module.css";
import { run, toastError } from "../components/save";
import { moveAll, previewMove, undoMove } from "./actions";
import { announce, pageHeading } from "./approval";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const orders = (n: number) => plural(n, "pedido", "pedidos");

const ask = (work: () => Promise<Move | null>) => run(async () => {
  const data = await work();
  return data ? { ok: true as const, data } : { ok: false as const, error: "Não foi possível mover. Recarrega a página e tenta outra vez." };
});

/* O que vai acontecer, só com as linhas que se aplicam. */
function effects({ moved, notices, notified, credits, due }: Move, from: OrderStatus, to: OrderStatus): string[] {
  const unwarned = moved.length - notices;
  const approving = from === "criado" && to !== "entregue";
  return [
    approving && "Cada pedido fica no dia que o cliente pediu.",
    approving && notices > 0 && `${plural(notices, "cliente é avisado", "clientes são avisados")} por WhatsApp dentro de 30 segundos.`,
    approving && unwarned > 0 && `${plural(unwarned, "cliente não recebe", "clientes não recebem")} aviso automático: envia a mensagem a partir do pedido.`,
    from === "criado" && credits.orders > 0 && `Descontam-se ${formatEuro(credits.cents)} de créditos em ${orders(credits.orders)}.`,
    to === "entregue" && due.orders > 0 && `${plural(due.orders, "pedido tem", "pedidos têm")} ${formatEuro(due.cents)} por cobrar. ${due.orders === 1 ? "Continua" : "Continuam"} por cobrar.`,
    to === "criado" && "Saem da cozinha e da rota.",
    to === "criado" && credits.orders > 0 && `Voltam ${formatEuro(credits.cents)} de créditos ao saldo, de ${orders(credits.orders)}.`,
    to === "criado" && notified > 0 && `${plural(notified, "cliente já recebeu", "clientes já receberam")} o aviso de confirmação.`,
  ].filter((line) => typeof line === "string");
}

const leftText = (left: Move["left"]) => left.length > 0 && `${left.length === 1 ? "Ficou" : "Ficaram"} de fora: ${left.slice(0, 5).map((o) => orderNumber(o.reference)).join(", ")}${left.length > 5 ? ` e mais ${left.length - 5}` : ""}.`;

async function undo(ids: number[], from: OrderStatus, to: OrderStatus) {
  const reply = await ask(() => undoMove(ids, to, from));
  if (!reply.ok) return toastError(reply.error);
  const { moved, left, notified } = reply.data!;
  announce({
    title: `${orders(moved.length)} de volta a ${statusLabels[from]}`,
    description: [
      left.length > 0 && `${plural(left.length, "pedido mudou entretanto e ficou como está", "pedidos mudaram entretanto e ficaram como estão")}.`,
      notified > 0 && `${plural(notified, "cliente já tinha recebido o aviso. Fala com ele", "clientes já tinham recebido o aviso. Fala com eles")}.`,
    ].filter(Boolean).join(" ") || undefined,
    color: left.length || notified ? "warning" : "success", duration: 8000,
  });
}

export type MoveRequest = { ids: number[]; from: OrderStatus; to: OrderStatus; delivery: string };
type Props = { request: MoveRequest; open: boolean; onClose: () => void; onMoved: (ids: number[]) => void; returnFocus: () => HTMLElement | null };

/* A janela de "Mover todos". Está no kanban e não na coluna, para não desaparecer quando a coluna se esvazia. */
export function MoveAll({ request: { ids, from, to, delivery }, open, onClose, onMoved, returnFocus }: Props) {
  const router = useRouter();
  const [move, setMove] = useState<Move | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const title = useRef<HTMLSpanElement>(null);

  const check = async () => {
    setError(null);
    const reply = await ask(() => previewMove(ids, from, to));
    if (reply.ok) setMove(reply.data!);
    else setError("Não foi possível verificar os pedidos. Verifica a ligação e tenta outra vez.");
  };
  const start = useRef(check);
  useEffect(() => { start.current(); }, []);
  useEffect(() => { if (open) title.current?.focus(); }, [open]);

  /* Com a gravação em curso, um segundo toque não faz nada. */
  const submit = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    const reply = await ask(() => moveAll(ids, from, to));
    working.current = false;
    setBusy(false);
    if (!reply.ok) {
      setError(reply.error);
      return router.refresh(); // não se sabe se chegou a gravar: é uma só transação, por isso passou tudo o que podia ou nada
    }
    const { moved, left } = reply.data!;
    onMoved(moved);
    onClose();
    announce({
      title: moved.length ? `${orders(moved.length)} ${to === "em_preparacao" ? "em preparação" : `em ${statusLabels[to]}`}` : "Nenhum pedido passou", description: leftText(left) || undefined,
      color: moved.length ? "success" : "warning", duration: 30_000,
      actions: moved.length ? (dismiss) => <Button size="sm" onClick={() => { dismiss(); undo(moved, from, to); }}>Anular</Button> : undefined,
    });
  };

  const none = move?.moved.length === 0;
  return (
    <Modal open={open} preventClose={busy} hideClose returnFocus={() => returnFocus() ?? pageHeading()} onClose={onClose} description={delivery}
      title={<span ref={title} tabIndex={-1} style={{ outline: "none" }}>{none ? "Nenhum pedido pode passar" : `Mover todos para ${statusLabels[to]}`}</span>}
      footer={
        <>
          <Button variant="ghost" aria-disabled={busy} onClick={() => busy || onClose()}>{none ? "Fechar" : "Voltar"}</Button>
          {move && !none && <Button variant="fill" color="primary" aria-disabled={busy} onClick={submit}>{busy ? "A mover…" : `Mover ${orders(move.moved.length)}`}</Button>}
          {!move && error && <Button onClick={check}>Tentar de novo</Button>}
        </>
      }>
      <div className={css.stack}>
        {error && <Banner color="danger" title={error} />}
        <div role="status" className={css.tight}>
          {!move && !error && <Text tone="muted">A verificar…</Text>}
          {move && !none && effects(move, from, to).map((line) => <Text key={line}>{line}</Text>)}
        </div>
        {move && move.left.length > 0 && (
          <section className={css.tight} aria-labelledby="ficam">
            <Text as="h3" id="ficam" weight="medium">{from === "criado" ? `Ficam em ${statusLabels[from]}` : "Ficam como estão"} ({move.left.length})</Text>
            <ul className={css.plainList}>
              {move.left.map((o) => (
                <li key={o.id}>
                  <Link href={`/admin/pedidos/${o.id}`} className={css.link} onClick={onClose}>{orderNumber(o.reference)} {o.name}</Link>
                  <Text size="sm" tone="muted">{o.reason}</Text>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}
