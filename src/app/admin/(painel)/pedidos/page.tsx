import type { Metadata } from "next";
import Link from "next/link";
import { asc } from "drizzle-orm";
import { Banner, Button, EmptyState, Text } from "uizg";
import { db } from "@/db";
import { readDeliveries } from "@/db/agenda";
import { readSettings } from "@/db/catalog";
import { BOARD_LIMIT, listOrders, orderAlerts, PAGE_SIZE, parseFilters, type ListedOrder } from "@/db/orders";
import { zones } from "@/db/schema";
import { addDays, formatDate, lisbonNow } from "@/lib/dates";
import { dueText, isConfirmed, moneyDetail } from "@/lib/credits";
import { nextDelivery } from "@/lib/delivery";
import { describeFilters, hasFilters } from "@/lib/filters";
import { formatEuro, orderNumber } from "@/lib/format";
import { itemTitle, paymentLabels, timeAgo } from "@/lib/orders";
import { itemsCount } from "@/lib/route";
import { requireUser } from "@/server/auth";
import { sendOverdueNotices } from "@/server/notices";
import { asksCode } from "@/server/whatsapp";
import { PageHeader } from "../components/page-header";
import { ClearFilters } from "../components/filter-bar";
import { PhoneBadge, StatusBadge, WhatsAppButton } from "./badges";
import { OrderFilters } from "./order-filters";
import { OrdersBoard, type BoardOrder } from "./orders-board";
import styles from "./pedidos.module.css";
import { listHref, noOrderFilters, orderFields } from "./query";
import { StatusActions } from "./status-actions";

export const metadata: Metadata = { title: "Pedidos" };

const empty = {
  proximos: { title: "Sem entregas de hoje em diante", description: "Os pedidos da loja aparecem aqui sozinhos. Também podes registar um à mão." },
  anteriores: { title: "Sem pedidos anteriores", description: "Os pedidos passam para aqui depois do dia de entrega." },
  cancelados: { title: "Sem pedidos cancelados", description: "Os pedidos que cancelares ficam guardados aqui." },
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  await sendOverdueNotices();
  const filters = parseFilters(await searchParams);
  const now = new Date();
  const today = lisbonNow(now).date;
  /* No kanban, sem `dia` no endereço abre a próxima entrega, como na Cozinha. */
  const deliveries = filters.board ? await readDeliveries(db, today, filters.day === "todos" ? null : filters.day) : [];
  const day = filters.day ?? nextDelivery(deliveries, today);
  const [{ orders, total }, alerts, allZones, asked] = await Promise.all([
    listOrders(db, { ...filters, day }, today), orderAlerts(db, today), db.select().from(zones).orderBy(asc(zones.position), asc(zones.id)), readSettings(db).then(({ login }) => asksCode(login)),
  ]);

  const dayTitle = (date: string) => {
    const year = date.slice(0, 4) === today.slice(0, 4) ? "" : ` de ${date.slice(0, 4)}`;
    const label = `${formatDate(date)}${year}`;
    return date === today ? `Hoje, ${label}` : date === addDays(today, 1) ? `Amanhã, ${label}` : label;
  };
  const fields = orderFields(filters, allZones);
  const pages = Math.ceil(total / PAGE_SIZE);
  const alertHref = (alert: typeof filters.alert) => listHref({ ...parseFilters({}), alert });
  /* O aviso que já está a filtrar vê-se na barra. */
  const notice = (alert: NonNullable<typeof filters.alert>, title: string) => filters.alert !== alert
    && <Button size="sm" variant="flat" color="warning" icon="alertTriangle" href={alertHref(alert)}>{title}</Button>;

  return (
    <div className={styles.page}>
      <PageHeader title="Pedidos"><Button href="/admin/pedidos/novo" icon="plus" variant="fill" color="primary">Novo pedido</Button></PageHeader>
      <div className={styles.alerts}>
      {alerts.unconfirmed > 0 && notice("por-confirmar", plural(alerts.unconfirmed, "pedido por confirmar", "pedidos por confirmar"))}
      {alerts.leftOpen > 0 && notice("por-fechar", plural(alerts.leftOpen, "pedido com entrega passada por fechar", "pedidos com entrega passada por fechar"))}
      {alerts.failedNotices > 0 && notice("avisos-falhados", plural(alerts.failedNotices, "pedido com avisos que falharam", "pedidos com avisos que falharam"))}
      </div>
      <OrderFilters filters={filters} zones={allZones} board={filters.board ? { deliveries, day, today } : null} />
      <Text size="sm" tone="muted" role="status">
        {(total > 0 || filters.page === 1) && `${plural(total, "pedido", "pedidos")}${filters.search && ` para “${filters.search}”${filters.board ? "" : ", em todas as datas e com os cancelados"}`}`}
      </Text>

      {orders.length === 0 && (
        filters.page > 1 ? <EmptyState icon="clipboardList" title="Esta página já não tem resultados" description="A lista ficou mais curta entretanto." actions={<ClearFilters label="Ver a primeira página" href={listHref(filters)} />} />
          : hasFilters(filters.search, fields) ? <EmptyState icon="search" title="Nenhum pedido corresponde" description={describeFilters(filters.search, fields)} actions={<ClearFilters href={listHref(filters, noOrderFilters)} />} />
          : filters.board ? <EmptyState icon="clipboardList" {...(day === "todos" ? empty.proximos : { title: "Sem pedidos nesta entrega", description: "Escolhe outra entrega, ou todas as próximas." })} />
          : <EmptyState icon="clipboardList" {...empty[filters.view]} actions={filters.view === "proximos" && <Button href="/admin/pedidos/novo" icon="plus">Novo pedido</Button>} />
      )}
      {filters.board && total > orders.length && <Banner color="warning" title={`A mostrar os primeiros ${BOARD_LIMIT} de ${total}. Escolhe uma entrega.`} />}
      {filters.board && orders.length > 0 && <OrdersBoard orders={orders.map(boardOrder)} day={day} today={today} />}
      {!filters.board && [...Map.groupBy(orders, (o) => o.deliveryDate)].map(([date, list]) => (
        <section key={date} className={styles.day}>
          <h2>{dayTitle(date)} <span>{plural(list[0].dayCount, "pedido", "pedidos")}</span></h2>
          {list.map((order) => <OrderRow key={order.id} order={order} now={now} asked={asked} />)}
        </section>
      ))}

      {!filters.board && pages > 1 && (
        <nav aria-label="Páginas" className={styles.pages}>
          {filters.page > 1 && <Button icon="chevronLeft" href={listHref(filters, { page: filters.page - 1 })}>Anterior</Button>}
          <Text tone="muted">Página {filters.page} de {pages}</Text>
          {filters.page < pages && <Button trailingIcon="chevronRight" href={listHref(filters, { page: filters.page + 1 })}>Seguinte</Button>}
        </nav>
      )}
    </div>
  );
}

const nameOf = (order: ListedOrder) => (order.erased ? "Cliente apagado" : order.name || "Sem nome");

/* Só o que o cartão mostra, mais o que é preciso para mudar o estado. */
function boardOrder(order: ListedOrder): BoardOrder {
  const { id, reference, status, phone, phoneVerified, useCredits, totalCents, creditCents, receivedCents, balanceCents, deliveryDate } = order;
  return {
    id, reference, status, phone, phoneVerified, useCredits, totalCents, creditCents, receivedCents, balanceCents, deliveryDate,
    name: nameOf(order), detail: `${order.zoneName} · ${itemsCount(order.items)}`, money: dueText(order),
  };
}

function OrderRow({ order, now, asked }: { order: ListedOrder; now: Date; asked: boolean }) {
  const name = nameOf(order);
  const { id, reference, status, phone, phoneVerified, useCredits, totalCents, creditCents, receivedCents, balanceCents } = order;
  const detail = moneyDetail(order);
  const extra = [phoneVerified && "Cliente identificado", useCredits && !isConfirmed(status) && status !== "cancelado" && "Quer usar créditos"].filter(Boolean).join(" · ");
  return (
    <article className={styles.order} data-status={order.status} aria-label={`${orderNumber(order.reference)}, ${name}`}>
      <div className={styles.who}>
        <Link href={`/admin/pedidos/${order.id}`}><span className={styles.number}>{orderNumber(order.reference)}</span> {name}</Link>
        {order.companyName && <Text size="sm" tone="muted">{order.companyName}</Text>}
        <div className={styles.badges}>
          <StatusBadge status={order.status} />
          {order.status === "criado" && <Text as="span" size="sm" className={styles.waiting}>{timeAgo(order.createdAt, now)}</Text>}
          {!phoneVerified && <PhoneBadge verified={phoneVerified} asked={asked} />}
        </div>
        {extra && <Text size="sm" tone="muted">{extra}</Text>}
      </div>
      <ul className={styles.items}>
        {order.items.map((item, i) => (
          <li key={i}><span className={styles.quantity}>{item.quantity}×</span> {itemTitle(item)}{item.sizeName && <strong> {item.sizeName}</strong>}</li>
        ))}
      </ul>
      <div className={styles.where}>
        <Text size="sm" weight="medium">{order.zoneName}</Text>
        <Text size="sm" tone="muted">{order.erased ? "Morada apagada" : order.address || "Morada por indicar"}</Text>
      </div>
      <div className={styles.total}>
        <Text weight="bold" numeric>{formatEuro(totalCents)}</Text>
        <Text size="sm" tone={order.paymentStatus === "por_combinar" ? undefined : "muted"} className={order.paymentStatus === "por_combinar" ? styles.unpaid : undefined}>{order.paymentStatus === "por_combinar" ? "Pagamento por combinar" : paymentLabels[order.paymentStatus]}</Text>
        {detail && <Text size="sm" tone="muted" numeric>{detail}</Text>}
      </div>
      <div className={styles.actions}>
        {order.phone && <WhatsAppButton phone={order.phone} aria-label={`WhatsApp de ${name} (abre num separador novo)`} />}
        <StatusActions order={{ id, reference, status, phone, phoneVerified, useCredits, totalCents, creditCents, receivedCents, balanceCents }} className={styles.status} />
      </div>
    </article>
  );
}
