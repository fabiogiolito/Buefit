import type { Metadata } from "next";
import Link from "next/link";
import { asc } from "drizzle-orm";
import { Badge, Banner, Button, EmptyState, Text } from "uizg";
import { db } from "@/db";
import { listOrders, orderAlerts, PAGE_SIZE, parseFilters, type ListedOrder } from "@/db/orders";
import { zones } from "@/db/schema";
import { addDays, formatDate, lisbonNow } from "@/lib/dates";
import { isConfirmed, moneyDetail } from "@/lib/credits";
import { formatEuro, orderNumber } from "@/lib/format";
import { itemTitle, timeAgo } from "@/lib/orders";
import { requireUser } from "@/server/auth";
import { PaymentBadge, StatusBadge, WhatsAppButton } from "./badges";
import { OrderFilters } from "./order-filters";
import styles from "./pedidos.module.css";
import { listHref } from "./query";
import { StatusActions } from "./status-actions";

export const metadata: Metadata = { title: "Pedidos" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const filters = parseFilters(await searchParams);
  const now = new Date();
  const today = lisbonNow(now).date;
  const [{ orders, total }, alerts, allZones] = await Promise.all([
    listOrders(db, filters, today), orderAlerts(db, today), db.select().from(zones).orderBy(asc(zones.position), asc(zones.id)),
  ]);

  const dayTitle = (date: string) => {
    const year = date.slice(0, 4) === today.slice(0, 4) ? "" : ` de ${date.slice(0, 4)}`;
    const label = `${formatDate(date)}${year}`;
    return date === today ? `Hoje, ${label}` : date === addDays(today, 1) ? `Amanhã, ${label}` : label;
  };
  const filtered = filters.search || filters.status || filters.payment || filters.zoneId || filters.from || filters.to || filters.alert;
  const pages = Math.ceil(total / PAGE_SIZE);
  const alertHref = (alert: typeof filters.alert) => listHref({ ...parseFilters({}), alert });
  const notice = (alert: NonNullable<typeof filters.alert>, title: string) => filters.alert === alert
    ? <Banner icon="listFilter" title={title} actions={<Button size="sm" href="/admin/pedidos">Ver todos</Button>} />
    : <Banner color="warning" title={<Link className={styles.alert} href={alertHref(alert)}>{title}</Link>} />;

  return (
    <div className={styles.page}>
      <div className={styles.title}>
        <Text size="title" as="h1">Pedidos</Text>
        <Button href="/admin/pedidos/novo" icon="plus" variant="fill" color="primary">Novo pedido</Button>
      </div>
      {alerts.neverReceived > 0 && notice("nunca-recebidos", plural(alerts.neverReceived, "pedido criado que nunca foi recebido", "pedidos criados que nunca foram recebidos"))}
      {alerts.leftOpen > 0 && notice("por-fechar", plural(alerts.leftOpen, "pedido com entrega passada por fechar", "pedidos com entrega passada por fechar"))}
      <OrderFilters filters={filters} zones={allZones} />
      <Text size="sm" tone="muted" role="status">
        {plural(total, "pedido", "pedidos")}{filters.search && ` para “${filters.search}”, em todas as datas e arquivados`}
      </Text>

      {orders.length === 0 && (
        <EmptyState
          title={filtered ? "Nenhum pedido corresponde aos filtros" : filters.view === "proximos" ? "Sem entregas de hoje em diante" : "Sem pedidos aqui"}
          actions={(filtered || filters.page > 1) && <Button href="/admin/pedidos">Limpar filtros</Button>}
        />
      )}
      {[...Map.groupBy(orders, (o) => o.deliveryDate)].map(([date, list]) => (
        <section key={date} className={styles.day}>
          <h2>{dayTitle(date)} <span>{plural(list[0].dayCount, "pedido", "pedidos")}</span></h2>
          {list.map((order) => <OrderRow key={order.id} order={order} now={now} />)}
        </section>
      ))}

      {pages > 1 && (
        <nav aria-label="Páginas" className={styles.pages}>
          {filters.page > 1 && <Button icon="chevronLeft" href={listHref(filters, { page: filters.page - 1 })}>Anterior</Button>}
          <Text tone="muted">Página {filters.page} de {pages}</Text>
          {filters.page < pages && <Button trailingIcon="chevronRight" href={listHref(filters, { page: filters.page + 1 })}>Seguinte</Button>}
        </nav>
      )}
    </div>
  );
}

function OrderRow({ order, now }: { order: ListedOrder; now: Date }) {
  const name = order.erased ? "Cliente apagado" : order.name || "Sem nome";
  const { id, status, phone, useCredits, totalCents, creditCents, receivedCents, balanceCents } = order;
  const detail = moneyDetail(order);
  return (
    <article className={styles.order} data-status={order.status} aria-label={`${orderNumber(order.id)}, ${name}`}>
      <div className={styles.who}>
        <Link href={`/admin/pedidos/${order.id}`}><span className={styles.number}>{orderNumber(order.id)}</span> {name}</Link>
        <div className={styles.badges}><StatusBadge status={order.status} /><PaymentBadge status={order.paymentStatus} />
          {useCredits && !isConfirmed(status) && status !== "arquivado" && <Badge color="primary" variant="outline">Quer usar créditos</Badge>}
        </div>
        {order.status === "criado" && <Text size="sm" className={styles.waiting}>Criado {timeAgo(order.createdAt, now)}, por receber</Text>}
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
        {detail && <Text size="sm" tone="muted" numeric>{detail}</Text>}
      </div>
      <div className={styles.actions}>
        {order.phone && <WhatsAppButton phone={order.phone} aria-label={`WhatsApp de ${name} (abre num separador novo)`} />}
        <StatusActions order={{ id, status, phone, useCredits, totalCents, creditCents, receivedCents, balanceCents }} className={styles.status} />
      </div>
    </article>
  );
}
