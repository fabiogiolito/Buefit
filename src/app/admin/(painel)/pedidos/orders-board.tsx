"use client";

import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState } from "react";
import { Board, BoardColumn, BoardItem, Dropdown, ListItem, Text } from "uizg";
import { shortDay } from "@/lib/dates";
import { orderNumber } from "@/lib/format";
import { orderStatuses, statusLabels, type OrderStatus } from "@/lib/orders";
import { statusLook } from "./badges";
import type { CreditOrder } from "./confirm-credits";
import { MoveAll, type MoveRequest } from "./move-all";
import css from "./orders-board.module.css";
import { StatusMenu, useStatusChange } from "./status-actions";

export type BoardOrder = CreditOrder & { name: string; detail: string; money: string; deliveryDate: string };

const columns = orderStatuses.filter((s) => s !== "cancelado");

/* Uma coluna por estado. Arrastar um cartão e usar o menu dele são a mesma função. */
export function OrdersBoard({ orders: saved, day, today }: { orders: BoardOrder[]; day: string; today: string }) {
  /* Nas passagens sem janela o cartão muda logo; se falhar, volta sozinho. */
  const [orders, setStatus] = useOptimistic(saved, (list, { id, to }: { id: number; to: OrderStatus }) => list.map((o) => (o.id === id ? { ...o, status: to } : o)));
  const [move, setMove] = useState<{ request: MoveRequest; turn: number; open: boolean } | null>(null);
  const board = useRef<HTMLDivElement>(null);

  /* Ao mudar de coluna o cartão é outro elemento e o foco perde-se: vai para a ligação dele, só se não estiver já noutro sítio. */
  const last = useRef<number | null>(null);
  const lastCard = () => board.current?.querySelector<HTMLElement>(`[data-order="${last.current}"] a`) ?? null;
  useEffect(() => { if (last.current !== null && document.activeElement === document.body) lastCard()?.focus(); }, [orders]);

  const { change } = useStatusChange({ onStart: (id, to) => setStatus({ id, to }), returnFocus: lastCard });
  const go = (order: BoardOrder, to: OrderStatus) => {
    last.current = order.id;
    change(order, to);
  };
  const openMove = (list: BoardOrder[], from: OrderStatus, to: OrderStatus) => {
    const days = new Set(list.map((o) => o.deliveryDate)).size;
    const delivery = day !== "todos" ? `Entrega: ${shortDay(day, today)}` : `Todas as próximas entregas: ${days} ${days === 1 ? "dia" : "dias"} de entrega`;
    setMove({ request: { ids: list.map((o) => o.id), from, to, delivery }, turn: (move?.turn ?? 0) + 1, open: true });
  };

  return (
    <section ref={board} className={css.wrapper} aria-label="Pedidos por estado">
      <Board className={css.board} onMove={(id, _from, to) => {
        const order = orders.find((o) => o.id === Number(id));
        if (order) go(order, to as OrderStatus);
      }}>
        {columns.map((status) => {
          const list = orders.filter((o) => o.status === status);
          return (
            <BoardColumn key={status} id={status} title={statusLabels[status]} icon={statusLook[status].icon} count={list.length}
              header={list.length > 0 && (
                <Dropdown label={<>Mover todos<span className="visually-hidden"> de {statusLabels[status]}</span></>} size="sm" menuSize="md">
                  {columns.filter((to) => to !== status).map((to) => <ListItem key={to} label={`Mover para ${statusLabels[to].toLowerCase()}`} onClick={() => openMove(list, status, to)} />)}
                </Dropdown>
              )}>
              {list.length ? (
                <ul className={css.cards} aria-label={statusLabels[status]}>
                  {list.map((order) => (
                    <li key={order.id} data-order={order.id}>
                      <BoardItem id={String(order.id)} className={css.card}
                        label={<Link href={`/admin/pedidos/${order.id}`} draggable={false}><span className={css.number}>{orderNumber(order.reference)}</span> {order.name}</Link>}
                        description={[day === "todos" && shortDay(order.deliveryDate, today), order.detail].filter(Boolean).join(" · ")}
                        note={order.money}
                        trailing={<StatusMenu order={order} onChange={(to) => go(order, to)} size="sm" />} />
                    </li>
                  ))}
                </ul>
              ) : <Text size="sm" tone="muted" className={css.none}>Sem pedidos</Text>}
            </BoardColumn>
          );
        })}
      </Board>
      {move && (
        <MoveAll key={move.turn} request={move.request} open={move.open} onClose={() => setMove((m) => m && { ...m, open: false })}
          onMoved={(ids) => { last.current = ids[0] ?? null; }} returnFocus={lastCard} />
      )}
    </section>
  );
}
