import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq, or } from "drizzle-orm";
import { Badge, Button, Card, Text } from "uizg";
import { db } from "@/db";
import { zones } from "@/db/schema";
import { formatDate } from "@/lib/dates";
import { formatEuro, orderNumber } from "@/lib/format";
import { itemTitle } from "@/lib/orders";
import { formatPhone } from "@/lib/phone";
import { requireUser } from "@/server/auth";
import { PaymentBadge, StatusBadge, WhatsAppButton } from "../../pedidos/badges";
import css from "../clientes.module.css";
import { frequency, inactiveLabel, waitingLabel } from "../query";
import { CustomerForm } from "./customer-form";
import { EraseCustomer } from "./erase";
import { loadCustomer } from "./load";

export const metadata: Metadata = { title: "Cliente" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const customer = await loadCustomer((await params).id);
  const zoneRows = await db.select({ id: zones.id, name: zones.name }).from(zones)
    .where(or(eq(zones.active, true), customer.zoneId ? eq(zones.id, customer.zoneId) : undefined)).orderBy(asc(zones.position), asc(zones.id));
  const { history } = customer;
  const day = (date: string | null) => (date ? formatDate(date, "numeric") : "—");

  return (
    <div className={css.page}>
      <div className={css.row}>
        <Text size="title" as="h1">{customer.name || "Sem nome"}</Text>
        {customer.inactive && <Badge color="warning" variant="flat" icon="clock">{inactiveLabel(customer.daysSince!)}</Badge>}
      </div>
      <div className={css.row}>
        <WhatsAppButton phone={customer.phone}>Abrir WhatsApp</WhatsAppButton>
        <Button icon="users" href={`/admin/clientes/${customer.id}/juntar`}>Juntar com outro cliente</Button>
      </div>
      <Card>
        <dl className={css.summary}>
          <div><dt>Encomendas</dt><dd>{customer.orders}{customer.waiting > 0 && <span>{waitingLabel(customer.waiting)}</span>}</dd></div>
          <div><dt>Valor acumulado</dt><dd>{formatEuro(customer.totalCents)}<span>{formatEuro(customer.paidCents)} cobrados</span><span>{formatEuro(customer.dueCents)} a cobrar</span></dd></div>
          <div><dt>Frequência</dt><dd>{frequency(customer.everyDays)}</dd></div>
          <div><dt>Primeira compra</dt><dd>{day(customer.firstDate)}</dd></div>
          <div><dt>Última compra</dt><dd>{day(customer.lastDate)}</dd></div>
        </dl>
      </Card>

      <div className={css.columns}>
        <div>
          <Card title="Pratos preferidos"><Favourites items={customer.dishes} /></Card>
          <Card title="Ingredientes mais escolhidos" description="Nas marmitas personalizadas e nos pokes."><Favourites items={customer.ingredients} /></Card>
          <Card title="Histórico" description="Os arquivados e os que nunca foram recebidos não entram nas somas.">
            {!history.length && <Text tone="muted">Ainda sem pedidos.</Text>}
            <ol className={css.history}>
              {history.map((order) => (
                <li key={order.id} data-archived={order.status === "arquivado"}>
                  <div className={css.row}>
                    <Link href={`/admin/pedidos/${order.id}`}>{orderNumber(order.id)}</Link>
                    <Text as="span">{formatDate(order.deliveryDate, "numeric")}</Text>
                    <Text as="span" numeric weight="medium" className={css.total}>{formatEuro(order.totalCents)}</Text>
                  </div>
                  <Text size="sm">{order.items.map((i) => `${i.quantity}× ${itemTitle(i)}${i.sizeName ? ` ${i.sizeName}` : ""}`).join(" · ")}</Text>
                  <div className={css.row}><StatusBadge status={order.status} /><PaymentBadge status={order.paymentStatus} /></div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div>
          <CustomerForm id={customer.id} version={customer.version} zones={zoneRows} oldPhones={customer.oldPhones.map(formatPhone)}
            saved={{ name: customer.name ?? "", phone: formatPhone(customer.phone), address: customer.address, zoneId: customer.zoneId ? String(customer.zoneId) : "", notes: customer.notes }} />
          <EraseCustomer id={customer.id} name={customer.name || "este cliente"}
            undelivered={history.filter((o) => o.status !== "arquivado" && o.status !== "entregue").map((o) => o.id)}
            unpaid={history.filter((o) => o.status === "entregue" && o.paymentStatus !== "pago").map((o) => o.id)} />
        </div>
      </div>
    </div>
  );
}

function Favourites({ items }: { items: { name: string; quantity: number }[] }) {
  if (!items.length) return <Text tone="muted">Ainda sem dados.</Text>;
  return <ol className={css.top}>{items.map((i) => <li key={i.name}><span>{i.name}</span><Text as="span" numeric weight="medium">{i.quantity}×</Text></li>)}</ol>;
}
