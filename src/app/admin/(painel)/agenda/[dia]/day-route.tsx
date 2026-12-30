"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Banner, Button, Card, Collapsible, confirm, EmptyState, Segmented, Text, useSortable } from "uizg";
import { formatDate } from "@/lib/dates";
import { moneyDetail, paidByCredits } from "@/lib/credits";
import { formatEuro, orderNumber } from "@/lib/format";
import type { OrderStatus, PaymentStatus } from "@/lib/orders";
import { isWaiting, SOON_TEXT, type NoticeState } from "@/lib/notices";
import { formatPhone } from "@/lib/phone";
import { routeGroups, type RouteGroup } from "@/lib/route";
import { WhatsAppButton } from "../../pedidos/badges";
import { run, toastError } from "../../components/save";
import { useNoticeRefresh } from "../../components/notice-refresh";
import { changeDispatched, saveOrder } from "../actions";
import styles from "../agenda.module.css";
import { DeliveryCard, done as announce, recall, wantsCredits } from "./delivery-card";

export type Delivery = {
  id: number; reference: string; status: OrderStatus; name: string; phone: string | null; phoneVerified: boolean | null; zoneId: number; zoneName: string; routePosition: number | null;
  address: string; notes: string | null; internalNotes: string | null; summary: string;
  totalCents: number; useCredits: boolean; creditCents: number; receivedCents: number; balanceCents: number; dueCents: number; paymentStatus: PaymentStatus; hasMethod: boolean; methodName: string | null; paidOn: string | null;
  mapUrl: string | null;
  reminderUrl: string | null; // null: já não faz sentido lembrar
  dispatched: string | null; // 'A caminho desde as 11:20'
  canDispatch: boolean;
  notice: { state: NoticeState; error: string | null } | null; // o do "a caminho" deste dia
  willNotify: boolean; // marcar agora avisa o cliente
  reminder: string | null; // 'Lembrete enviado às 17:32 por Ana'
};
export type Method = { id: number; name: string };
type Zone = { id: number; name: string };
type Props = { notices: "ligados" | "simulados" | "desligados"; date: string; past: boolean; view: "preparar" | "estafeta"; deliveries: Delivery[]; created: Delivery[]; zones: Zone[]; methods: Method[] };

/* O que falta cobrar e o dinheiro já cobrado. Os créditos não entram em nenhum dos dois. */
const due = (list: Delivery[]) => formatEuro(list.reduce((sum, d) => sum + d.dueCents, 0));
const collected = (list: Delivery[]) => formatEuro(list.reduce((sum, d) => sum + d.totalCents - d.creditCents - d.dueCents, 0));
const idsOf = (groups: RouteGroup<Delivery>[]) => groups.map((g) => g.orders.map((o) => o.id));
/* Troca de lugar com o vizinho. */
const swap = <T,>(list: T[], i: number, by: number) => {
  const next = [...list];
  next.splice(i + by, 0, ...next.splice(i, 1));
  return next;
};

export function DayRoute({ notices, date, past, view, deliveries, created, zones, methods }: Props) {
  const router = useRouter();
  /* A ordem nova vê-se logo e vale até o servidor responder; se falhar, volta sozinha à que está gravada. */
  const [moved, setMoved] = useOptimistic<number[] | null>(null);
  const [failed, setFailed] = useState<number[] | null>(null);
  const [message, setMessage] = useState("");
  const turn = useRef(0);
  const groups = routeGroups(moved ? deliveries.map((d) => ({ ...d, routePosition: moved.indexOf(d.id) + 1 || null })) : deliveries, zones);
  const route = groups.flatMap((g) => g.orders);

  /* Ao voltar do WhatsApp ou de outro dia, a página atualiza-se: estados, lembretes e o "amanhã" das mensagens. */
  useEffect(() => {
    const visible = () => { if (document.visibilityState === "visible") router.refresh(); };
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [router]);

  const reorder = (ids: number[], text: string) => {
    setMessage(text);
    setFailed(null);
    const mine = ++turn.current;
    startTransition(async () => {
      setMoved(ids);
      await new Promise((resolve) => setTimeout(resolve, 400)); // arrastar muda a ordem muitas vezes: só se grava a última
      if (mine !== turn.current) return;
      const result = await run(() => saveOrder(date, ids));
      if (!result.ok && mine === turn.current) startTransition(() => { setFailed(ids); setMessage(""); });
    });
  };
  const placeGroup = (i: number, by: number) => {
    const next = swap(groups, i, by);
    reorder(idsOf(next).flat(), `${groups[i].name} passou para a posição ${i + by + 1} de ${groups.length} zonas`);
  };
  const placeOrder = (i: number, ids: number[], id: number) => {
    const all = idsOf(groups);
    all[i] = ids;
    const { reference, name } = groups[i].orders.find((o) => o.id === id)!;
    reorder(all.flat(), `${orderNumber(reference)}, ${name}, passou para a posição ${ids.indexOf(id) + 1} de ${ids.length} em ${groups[i].name}`);
  };

  /* Um cartão que muda de lista leva o foco com ele e perde-o: passa para o título da lista. */
  const list = useRef<HTMLHeadingElement>(null);
  const cardMoved = useRef(false);
  useEffect(() => {
    if (!cardMoved.current) return;
    cardMoved.current = false;
    if (document.activeElement === document.body) list.current?.focus({ preventScroll: true });
  }, [deliveries]);
  const onChanged = () => { cardMoved.current = true; };

  /* Marca toda a rota que falta. O servidor volta a ignorar o que entretanto mudou. */
  const waiting = route.filter((d) => d.canDispatch);
  const [leaving, startLeaving] = useTransition();
  useNoticeRefresh(route.some((d) => d.dispatched && d.notice && isWaiting(d.notice.state)));
  const deliveriesText = (n: number) => (n === 1 ? "1 entrega" : `${n} entregas`);
  const toolbar = useRef<HTMLDivElement>(null);
  const leave = async () => {
    if (leaving) return;
    const told = waiting.filter((d) => d.willNotify).length;
    const rest = waiting.length - told;
    const people = (n: number) => (n === 1 ? "1 cliente recebe" : `${n} clientes recebem`);
    const description = notices === "desligados" ? "O aviso automático está desligado em Loja, por isso ninguém é avisado."
      : notices === "simulados" ? "O WhatsApp não está ligado: os avisos ficam simulados e nada é enviado."
      : !told ? "Nenhum cliente recebe o aviso." : `${people(told)} o aviso${rest ? `, ${rest} não` : ""}.`;
    if (!(await confirm({ title: `Marcar ${deliveriesText(waiting.length)} a caminho?`, description, confirmLabel: "Marcar a caminho", cancelLabel: "Cancelar" }))) return;
    startLeaving(async () => {
      const result = await run(() => changeDispatched(waiting.map((d) => d.id), date, true));
      if (!result.ok) return void toastError(result.error);
      const { ids, notices: queued } = result.data;
      toolbar.current?.focus({ preventScroll: true }); // o botão desaparece
      announce(deliveriesText(ids.length), "a caminho", recall(ids, date), queued ? queued === 1 && ids.length === 1 ? SOON_TEXT : `${queued === 1 ? "1 cliente é avisado" : `${queued} clientes são avisados`} dentro de 30 segundos.` : undefined);
    });
  };

  const delivered = route.filter((d) => d.status === "entregue");
  const reminded = route.filter((d) => d.reminder).length;
  const card = (d: Delivery) => <DeliveryCard key={d.id} date={date} delivery={d} methods={methods} large={view === "estafeta"} place={route.indexOf(d) + 1} onChanged={onChanged} />;

  const todo = route.filter((d) => d.status !== "entregue");
  const toCollect = delivered.filter((d) => d.paymentStatus !== "pago");
  const done = delivered.filter((d) => d.paymentStatus === "pago");

  return (
    <>
      <div className={`${styles.stack} ${styles.screen}`}>
        <dl className={styles.stats}>
          <div><dt>Entregas feitas</dt><dd>{delivered.length} de {route.length}</dd></div>
          <div><dt>Por cobrar</dt><dd>{due(route)}</dd></div>
          <div><dt>Cobrado</dt><dd>{collected(route)}</dd></div>
          <div><dt>Lembretes enviados</dt><dd>{reminded} de {route.length}</dd></div>
        </dl>
        <div ref={toolbar} tabIndex={-1} role="group" aria-label="Rota" className={styles.toolbar}>
          <Segmented aria-label="Vista" value={view} onChange={(v) => v !== view && router.replace(`/admin/agenda/${date}${v === "estafeta" ? "?vista=estafeta" : ""}`, { scroll: false })}
            items={[{ value: "preparar", label: "Preparar" }, { value: "estafeta", label: "Estafeta" }]} />
          {waiting.length > 0 && <Button icon="truck" aria-disabled={leaving} onClick={leave}>{leaving ? "A gravar…" : "Rota a caminho"}</Button>}
          <Button icon="printer" onClick={() => window.print()}>Imprimir</Button>
        </div>
        {failed && <Banner color="danger" title="A ordem não ficou gravada" description="Verifica a ligação e tenta outra vez." actions={<Button onClick={() => reorder(failed, "")}>Tentar de novo</Button>} />}
        <div className="visually-hidden" aria-live="polite">{message}</div>

        {!route.length && (
          <EmptyState icon="calendarDays" title="Sem entregas neste dia"
            description={created.length ? "Os pedidos por confirmar estão em baixo." : past ? "Nenhum pedido ficou marcado para este dia." : "Os pedidos aparecem aqui quando a equipa os marca como recebidos."}
            actions={!past && !created.length && <Button href="/admin/pedidos/novo" icon="plus">Novo pedido</Button>} />
        )}

        {view === "preparar" && groups.map((group, i) => (
          <section key={group.zoneId} className={styles.stack} aria-label={group.name}>
            <div className={styles.zone}>
              <h2>{group.name} <span>{group.orders.length === 1 ? "1 entrega" : `${group.orders.length} entregas`}</span></h2>
              {groups.length > 1 && <Movers name={`a zona ${group.name}`} first={i === 0} last={i === groups.length - 1} onMove={(by) => placeGroup(i, by)} />}
            </div>
            <SortableOrders orders={group.orders} onReorder={(ids, id) => placeOrder(i, ids, id)}>{card}</SortableOrders>
          </section>
        ))}

        {view === "estafeta" && route.length > 0 && (
          <div className={`${styles.stack} ${styles.courier}`}>
            <h2 ref={list} tabIndex={-1} className={styles.heading}>Por entregar ({todo.length})</h2>
            {todo.length ? todo.map(card) : <EmptyState size="sm" icon="checkCheck" title="Está tudo entregue" description={toCollect.length ? "Só falta cobrar o que está em baixo." : "Não falta entregar nem cobrar nada neste dia."} />}
            {toCollect.length > 0 && <><h2 className={styles.heading}>Entregues, falta cobrar ({toCollect.length})</h2>{toCollect.map(card)}</>}
            {done.length > 0 && <Collapsible title={`Concluídas (${done.length})`}><div className={styles.stack}>{done.map(card)}</div></Collapsible>}
          </div>
        )}

        {created.length > 0 && (
          <Card title={`Por confirmar (${created.length})`} description="Ocupam uma vaga, mas a mensagem ainda não chegou à equipa. Não entram na rota nem nos valores.">
            <ul className={styles.created}>
              {created.map((d) => (
                <li key={d.id}>
                  <div><Link href={`/admin/pedidos/${d.id}`}>{orderNumber(d.reference)} {d.name}</Link><Text size="sm" tone="muted">{d.zoneName} · {d.summary}</Text></div>
                  {d.phone && <WhatsAppButton phone={d.phone} aria-label={`WhatsApp de ${d.name} (abre num separador novo)`} />}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      <PrintSheet date={date} groups={groups} />
    </>
  );
}

/* aria-disabled em vez de disabled: ao chegar ao topo, o botão não pode perder o foco. */
function Movers({ name, first, last, onMove }: { name: string; first: boolean; last: boolean; onMove: (by: number) => void }) {
  return (
    <div className={styles.movers}>
      <Button variant="ghost" icon="arrowUp" aria-label={`Subir ${name}`} aria-disabled={first} onClick={() => first || onMove(-1)} />
      <Button variant="ghost" icon="arrowDown" aria-label={`Descer ${name}`} aria-disabled={last} onClick={() => last || onMove(1)} />
    </div>
  );
}

/* useSortable e não SortableList, que anuncia os movimentos em inglês. */
function SortableOrders({ orders, onReorder, children }: { orders: Delivery[]; onReorder: (ids: number[], id: number) => void; children: (d: Delivery) => React.ReactNode }) {
  const ids = orders.map((o) => o.id);
  const { dragging, containerProps, itemProps } = useSortable<HTMLOListElement>({
    ids: ids.map(String), orientation: "vertical", onReorder: (next, id) => onReorder(next.map(Number), Number(id)),
    focusTarget: (item) => (item.contains(document.activeElement) ? (document.activeElement as HTMLElement) : item.querySelector<HTMLElement>("[data-handle]")),
  });
  return (
    <ol className={styles.orders} {...containerProps}>
      {orders.map((order, i) => {
        const { draggable, onDragStart, onDragEnd, "aria-keyshortcuts": shortcuts, ...target } = itemProps(String(order.id), orderNumber(order.reference));
        const name = `${orderNumber(order.reference)}, ${order.name}`;
        return (
          <li key={order.id} {...target} className={styles.sortable} data-dragging={dragging === String(order.id) || undefined}>
            {orders.length > 1 && (
              <div className={styles.side}>
                <Movers name={name} first={i === 0} last={i === orders.length - 1} onMove={(by) => onReorder(swap(ids, i, by), order.id)} />
                <Button variant="ghost" icon="gripVertical" className={styles.handle} data-handle="" aria-label={`Reordenar ${name}: arrasta ou usa Alt e as setas`}
                  draggable={draggable} aria-keyshortcuts={shortcuts} onDragEnd={onDragEnd}
                  onDragStart={(e) => {
                    const li = e.currentTarget.closest("li")!;
                    const box = li.getBoundingClientRect();
                    e.dataTransfer.setDragImage(li, e.clientX - box.left, e.clientY - box.top); // o cartão inteiro, não só a pega
                    onDragStart(e);
                  }} />
              </div>
            )}
            {children(order)}
          </li>
        );
      })}
    </ol>
  );
}

/* A folha da rota: só aparece no papel, igual nas duas vistas. */
function PrintSheet({ date, groups }: { date: string; groups: RouteGroup<Delivery>[] }) {
  const route = groups.flatMap((g) => g.orders);
  return (
    <div className={styles.sheet}>
      <h1>Entregas de {formatDate(date)} de {date.slice(0, 4)}</h1>
      <p>{route.length === 1 ? "1 entrega" : `${route.length} entregas`} · Por cobrar: {due(route)}</p>
      {groups.map((group) => (
        <section key={group.zoneId}>
          <h2>{group.name}</h2>
          {group.orders.map((d) => (
            <article key={d.id}>
              <div>
                <p><strong>{route.indexOf(d) + 1}. {orderNumber(d.reference)} {d.name}</strong>{d.phone && ` · ${formatPhone(d.phone)}`}</p>
                <p>{d.address || (d.phone ? "Sem morada" : "Morada apagada")}</p>
                <p>{d.summary}</p>
                {d.notes && <p>Notas: {d.notes}</p>}
                {d.internalNotes && <p>Equipa: {d.internalNotes}</p>}
              </div>
              <div className={styles.checks}>
                <strong>{paidByCredits(d) ? "Pago com créditos" : d.paymentStatus === "pago" ? "Pago" : `A cobrar ${formatEuro(d.dueCents)}`}</strong>
                {moneyDetail(d) && <span>Total {formatEuro(d.totalCents)}, {moneyDetail(d)}</span>}
                {wantsCredits(d) && <span>Quer usar créditos: aprovar antes de cobrar</span>}
                {d.paymentStatus === "por_combinar" && <span>Pagamento por combinar</span>}
                <span><i data-on={d.status === "entregue" || undefined} /> Entregue</span>
                <span><i data-on={d.paymentStatus === "pago" || undefined} /> Cobrado</span>
              </div>
            </article>
          ))}
        </section>
      ))}
    </div>
  );
}
