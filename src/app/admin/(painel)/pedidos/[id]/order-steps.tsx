import { Card, Icon, Text } from "uizg";
import type { OrderView } from "@/db/orders";
import { formatDate, shortMoment } from "@/lib/dates";
import { formatEuro } from "@/lib/format";
import { nextStep, orderSteps, statusLabels, type OrderStep } from "@/lib/orders";
import { StatusActions } from "../status-actions";
import styles from "./pedido.module.css";
import list from "../pedidos.module.css";

const onTheWay = (o: OrderView) => (o.status === "aprovado" || o.status === "em_preparacao") && o.dispatchedAt;
/* Um pedido que já saiu para entrega só falta entregar, mesmo que ninguém tenha marcado a preparação. */
export const stepAfter = (o: OrderView) => (onTheWay(o) ? nextStep.em_preparacao : nextStep[o.status]);

/* O que se passa com o pedido e o que fazer a seguir. */
function guide(o: OrderView, steps: OrderStep[]): { title: string; text: string } {
  const day = formatDate(o.deliveryDate);
  if (onTheWay(o)) return { title: "Próximo passo: entregar", text: "Já saiu para entrega. Quando o cliente o receber, marca-o como entregue." };
  switch (o.status) {
    case "criado": return { title: "Próximo passo: receber", text: "O pedido foi feito no site. Quando receberes a mensagem do cliente no WhatsApp, marca-o como recebido." };
    case "recebido": return { title: "Próximo passo: aprovar", text: `Ainda não está confirmado. Ao aprovar, confirmas o dia de entrega${o.erased ? "." : " e ficas com a mensagem para o cliente pronta a enviar."}` };
    case "aprovado": return { title: "Próximo passo: preparar", text: `Está confirmado para ${day}. Quando a cozinha começar, inicia a preparação.` };
    case "em_preparacao": return { title: "Próximo passo: entregar", text: `A cozinha está a prepará-lo para ${day}. Quando o cliente o receber, marca-o como entregue.` };
    case "entregue": return o.dueCents
      ? { title: "Entregue, mas por pagar", text: `Falta cobrar ${formatEuro(o.dueCents)}. Quando receberes, regista-o em “Pagamento”.` }
      : { title: "Pedido concluído", text: "Está entregue e não falta cobrar nada." };
    case "arquivado": {
      const archived = o.history.find((h) => h.to === "arquivado");
      const reached = statusLabels[steps.findLast((s) => s.state === "concluida")!.status];
      return {
        title: "Pedido arquivado",
        text: `${archived ? `Arquivado a ${shortMoment(archived.at)} por ${archived.by ?? "Loja"}. ` : ""}Já não conta para a cozinha, a agenda nem as estatísticas. Tinha chegado a “${reached}”: se o repuseres, volta a esse estado.`,
      };
    }
  }
}

const stateText = { concluida: "Concluída", atual: "Etapa atual", saltada: "Saltada", por_fazer: "Por fazer" };

export function OrderSteps({ order, onVersion }: { order: OrderView; onVersion: (previous: string, version: string) => void }) {
  const steps = orderSteps(order.status, order.history);
  const next = stepAfter(order);
  const { title, text } = guide(order, steps);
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
        <div className={styles.guide}>
          <div>
            <Text as="h2" size="lg" weight="bold">{title}</Text>
            <Text>{text}</Text>
          </div>
          <StatusActions order={order} next={next} onVersion={onVersion} className={list.headStatus} />
        </div>
      </div>
    </Card>
  );
}
