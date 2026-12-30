"use client";

import { useTransition } from "react";
import { Badge, Button, Card, confirm, Text, toast } from "uizg";
import type { OrderView } from "@/db/orders";
import { isConfirmed } from "@/lib/credits";
import { shortMoment } from "@/lib/dates";
import { isWaiting, noticeError, noticeLabels, noticeTemplates, type NoticeState } from "@/lib/notices";
import css from "../../components/admin.module.css";
import { useNoticeRefresh } from "../../components/notice-refresh";
import { attempt } from "../../attempt";
import { resendNotice } from "../actions";
import { WhatsAppButton } from "../badges";

type Notice = OrderView["notices"]["list"][number];
export const noticeColors: Partial<Record<NoticeState, "primary" | "success" | "danger" | "warning">> = { enviado: "primary", entregue: "success", falhou: "danger", simulado: "warning" };

function detail({ state, at, error }: Notice): string {
  if (state === "por_enviar") return "Sai dentro de momentos.";
  if (state === "a_enviar") return "Está a sair.";
  if (state === "falhou") return `${noticeError(error)}.`;
  if (state === "simulado") return "Não foi enviado. Com o WhatsApp ligado, seria assim:";
  return `${at ? `A ${shortMoment(at)}.` : ""}${state === "enviado" ? " A Meta aceitou, mas ainda não confirmou a entrega." : ""}`;
}

export function NoticesCard({ order }: { order: OrderView }) {
  const [pending, startTransition] = useTransition();
  const { on, block, list, repliedAt } = order.notices;
  useNoticeRefresh(list.some((n) => isWaiting(n.state)));
  if (!list.length && !repliedAt && !on.confirmed && !on.onTheWay) return null;

  const resend = async (notice: Notice) => {
    if (pending) return;
    if (notice.uncertain && !(await confirm({
      title: "Enviar outra vez?", description: "A mensagem anterior pode ter chegado. Se chegou, o cliente recebe-a duas vezes.", confirmLabel: "Enviar outra vez", cancelLabel: "Cancelar",
    }))) return;
    startTransition(async () => {
      const queued = await attempt(() => resendNotice(notice.id));
      if (queued !== undefined) toast(queued ? { title: "O aviso está a sair", color: "success" } : { title: "Ainda não foi reenviado", description: "Entre duas tentativas tem de passar um minuto. Confirma o estado do aviso e tenta de novo.", color: "warning" });
    });
  };
  const empty = order.status === "arquivado" ? null
    : !isConfirmed(order.status) && on.confirmed ? "O cliente é avisado quando aprovares o pedido." : "Ainda não saiu nenhum aviso deste pedido.";
  return (
    <Card title="Avisos ao cliente">
      <div className={css.stack}>
        {block ? <Text>Sem avisos: {block}.</Text> : !list.length && empty && <Text>{empty}</Text>}
        {list.map((notice) => (
          <div key={notice.id} className={css.tight} role="group" aria-label={noticeTemplates[notice.kind].title}>
            <div className={css.row}>
              <Text weight="medium">{noticeTemplates[notice.kind].title}</Text>
              <Badge variant="flat" color={noticeColors[notice.state]}>{noticeLabels[notice.state]}</Badge>
            </div>
            <Text size="sm" role="status">{detail(notice)}</Text>
            {notice.text && <div className={css.preview}>{notice.text}</div>}
            {notice.state === "falhou" && notice.canRetry && (
              <div><Button size="sm" icon="send" aria-disabled={pending} onClick={() => resend(notice)}>Enviar outra vez<span className="visually-hidden">: {noticeTemplates[notice.kind].title}</span></Button></div>
            )}
          </div>
        ))}
        {repliedAt && (
          <div className={css.tight}>
            <Text>Respondeu a um aviso a {shortMoment(repliedAt)}.</Text>
            {order.phone && <div><WhatsAppButton size="sm" phone={order.phone}>Abrir WhatsApp</WhatsAppButton></div>}
          </div>
        )}
      </div>
    </Card>
  );
}
