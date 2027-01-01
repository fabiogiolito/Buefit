import { Card, Icon, Text } from "uizg";
import type { OrderView } from "@/db/orders";
import { shortMoment } from "@/lib/dates";
import { nextStep, orderSteps, statusLabels } from "@/lib/orders";
import { StatusActions } from "../status-actions";
import styles from "./pedido.module.css";
import list from "../pedidos.module.css";

const onTheWay = (o: OrderView) => (o.status === "confirmado" || o.status === "em_preparacao") && o.dispatchedAt;
/* Um pedido que já saiu para entrega só falta entregar, mesmo que ninguém tenha marcado a preparação. */
export const stepAfter = (o: OrderView) => (onTheWay(o) ? nextStep.em_preparacao : nextStep[o.status]);

const stateText = { concluida: "Concluída", atual: "Etapa atual", saltada: "Saltada", por_fazer: "Por fazer" };

export function OrderSteps({ order, onVersion }: { order: OrderView; onVersion: (previous: string, version: string) => void }) {
  const steps = orderSteps(order.status, order.history);
  const next = stepAfter(order);
  const cancelled = order.status === "cancelado" && order.history.find((h) => h.to === "cancelado");
  return (
    <Card role="region" aria-label="Etapas do pedido">
      <div className={styles.progress}>
        <ol className={styles.steps}>
          {steps.map(({ status, state, at, by }, i) => {
            const isNext = status === next?.to;
            return (
              <li key={status} className={styles.step} data-state={isNext ? "seguinte" : state} aria-current={state === "atual" ? "step" : undefined}>
                <span className={styles.marker} aria-hidden>{state === "atual" || state === "concluida" ? <Icon name="check" /> : state === "saltada" ? <Icon name="minus" /> : i + 1}</span>
                <div className={styles.stepText}>
                  <span className={styles.stepName}>{statusLabels[status]}<span className="visually-hidden">: {isNext ? "a seguir" : stateText[state].toLowerCase()}</span></span>
                  {at && <Text as="span" size="sm" tone="muted">{shortMoment(at)} · {by ?? "Loja"}</Text>}
                  {(state === "atual" || state === "concluida") && !at && <Text as="span" size="sm" tone="muted">Sem data registada</Text>}
                  {state === "saltada" && <Text as="span" size="sm" tone="muted" aria-hidden>Saltada</Text>}
                  {status === "entregue" && onTheWay(order) ? <Text as="span" size="sm" weight="medium">A caminho desde {shortMoment(order.dispatchedAt!)}</Text>
                    : isNext && <Text as="span" size="sm" tone="muted" aria-hidden>A seguir</Text>}
                </div>
              </li>
            );
          })}
        </ol>
        {cancelled && <Text>Cancelado a {shortMoment(cancelled.at)} por {cancelled.by ?? "Loja"}.</Text>}
        <StatusActions showCancel order={order} next={next} onVersion={onVersion} className={list.headStatus} />
      </div>
    </Card>
  );
}
