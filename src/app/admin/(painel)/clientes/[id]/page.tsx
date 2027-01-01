import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq, inArray, or } from "drizzle-orm";
import { Badge, Button, Card, Collapsible, EmptyState, Text } from "uizg";
import { db } from "@/db";
import { listMovements } from "@/db/credits";
import { zones } from "@/db/schema";
import { moneyDetail } from "@/lib/credits";
import { formatDate, lisbonNow } from "@/lib/dates";
import { formatEuro, orderNumber } from "@/lib/format";
import { itemTitle } from "@/lib/orders";
import { formatPhone } from "@/lib/phone";
import { requireUser } from "@/server/auth";
import { getPaymentMethods } from "@/server/settings";
import { PageHeader } from "../../components/page-header";
import { PaymentBadge, StatusBadge, WhatsAppButton } from "../../pedidos/badges";
import css from "../clientes.module.css";
import { frequency, inactiveLabel, waitingLabel } from "../query";
import { Addresses } from "./addresses";
import { Credits } from "./credits";
import { CustomerForm } from "./customer-form";
import { EraseCustomer } from "./erase";
import { CustomerNotices } from "./notices";
import { loadCustomer } from "./load";
import { ShopAccess } from "./shop-access";

const RECENT = 5; // os que se veem logo no histórico

export const metadata: Metadata = { title: "Cliente" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const customer = await loadCustomer((await params).id);
  const zoneRows = await db.select({ id: zones.id, name: zones.name }).from(zones)
    .where(or(eq(zones.active, true), inArray(zones.id, customer.addresses.flatMap((a) => a.zoneId ?? [])))).orderBy(asc(zones.position), asc(zones.id));
  const [movements, methods] = await Promise.all([listMovements(db, customer.id), getPaymentMethods()]);
  const { history } = customer;
  const day = (date: string | null) => (date ? formatDate(date, "numeric") : "—");

  return (
    <div className={css.page}>
      <PageHeader title={customer.name || "Sem nome"} back={{ href: "/admin/clientes", label: "Clientes" }} badges={customer.inactive && <Badge color="warning" variant="flat" icon="clock">{inactiveLabel(customer.daysSince!)}</Badge>}>
        <Button variant="ghost" icon="users" href={`/admin/clientes/${customer.id}/juntar`}>Juntar com outro cliente</Button>
        <WhatsAppButton phone={customer.phone}>Abrir WhatsApp</WhatsAppButton>
      </PageHeader>
      <Card>
        <dl className={css.summary}>
          <div><dt>Encomendas</dt><dd>{customer.orders}{customer.waiting > 0 && <span>{waitingLabel(customer.waiting)}</span>}</dd></div>
          <div><dt>Valor acumulado</dt><dd>{formatEuro(customer.totalCents)}<span>{formatEuro(customer.paidCents)} cobrados</span>{customer.prepaidCents > 0 && <span>{formatEuro(customer.prepaidCents)} em créditos pagos antes</span>}<span>{formatEuro(customer.dueCents)} a cobrar</span>{customer.tradeCents > 0 && <span>Fora da soma: {formatEuro(customer.tradeCents)} em créditos de troca</span>}</dd></div>
          <div><dt>Frequência</dt><dd>{frequency(customer.everyDays)}</dd></div>
          <div><dt>Primeira compra</dt><dd>{day(customer.firstDate)}</dd></div>
          <div><dt>Última compra</dt><dd>{day(customer.lastDate)}</dd></div>
        </dl>
      </Card>

      <div className={css.columns}>
        <div>
          {history.length > 0 && (
            <div className={css.pair}>
              <Card title="Pratos preferidos">
                {customer.dishes.length ? <Favourites items={customer.dishes} /> : <EmptyState size="sm" icon="utensils" title="Ainda sem pratos preferidos" description="Contam os pedidos confirmados." />}
              </Card>
              <Card title="Ingredientes mais escolhidos">
                {customer.ingredients.length ? <Favourites items={customer.ingredients} /> : <EmptyState size="sm" icon="salad" title="Ainda sem ingredientes" description="Contam só as marmitas personalizadas e os pokes dos pedidos confirmados." />}
              </Card>
            </div>
          )}
          <Card title="Histórico" description={history.some((o) => o.status === "cancelado" || o.status === "criado") ? "Os cancelados e os por confirmar não entram nas somas." : undefined}>
            {!history.length && <EmptyState size="sm" icon="clipboardList" title="Ainda sem pedidos" description="Os pratos preferidos e a frequência aparecem depois do primeiro pedido confirmado." actions={<Button href="/admin/pedidos/novo" icon="plus">Novo pedido</Button>} />}
            {history.length > 0 && <History orders={history.slice(0, RECENT)} />}
            {history.length > RECENT && <Collapsible title={`Pedidos anteriores (${history.length - RECENT})`}><History orders={history.slice(RECENT)} /></Collapsible>}
          </Card>
        </div>
        <div>
          <Credits id={customer.id} tradeCents={customer.tradeBalanceCents} prepaidCents={customer.balanceCents - customer.tradeBalanceCents} movements={movements}
            methods={methods.map(({ id, name }) => ({ id, name }))} today={lisbonNow().date} />
          <CustomerForm sessions={customer.sessions} hasCode={!!customer.accessCodeAt} id={customer.id} version={customer.version} oldPhones={customer.oldPhones.map(formatPhone)}
            saved={{ name: customer.name ?? "", phone: formatPhone(customer.phone), notes: customer.notes, companyName: customer.companyName ?? "", discountPercent: customer.discountPercent ? String(customer.discountPercent) : "" }} />
          <Addresses id={customer.id} addresses={customer.addresses} zones={zoneRows} />
          <ShopAccess id={customer.id} lastLoginAt={customer.lastLoginAt} accessCodeAt={customer.accessCodeAt} sessions={customer.sessions} />
          <CustomerNotices id={customer.id} phone={customer.phone} {...customer.notices} />
          <EraseCustomer id={customer.id} balanceCents={customer.balanceCents} name={customer.name || "este cliente"}
            undelivered={history.filter((o) => o.status !== "cancelado" && o.status !== "entregue").map(({ id, reference }) => ({ id, reference }))}
            unpaid={history.filter((o) => o.status === "entregue" && o.paymentStatus !== "pago").map(({ id, reference }) => ({ id, reference }))} />
        </div>
      </div>
    </div>
  );
}

function History({ orders }: { orders: Awaited<ReturnType<typeof loadCustomer>>["history"] }) {
  return (
    <ol className={css.history}>
      {orders.map((order) => (
        <li key={order.id} data-cancelled={order.status === "cancelado"}>
          <div className={css.row}>
            <Link href={`/admin/pedidos/${order.id}`}>{orderNumber(order.reference)}</Link>
            <Text as="span">{formatDate(order.deliveryDate, "numeric")}</Text>
            <StatusBadge status={order.status} /><PaymentBadge status={order.paymentStatus} />
            <Text as="span" numeric weight="medium" className={css.total}>{formatEuro(order.totalCents)}</Text>
          </div>
          <Text size="sm" tone="muted">{order.items.map((i) => `${i.quantity}× ${itemTitle(i)}${i.sizeName ? ` ${i.sizeName}` : ""}`).join(" · ")}</Text>
          {moneyDetail(order) && <Text size="sm" tone="muted">{moneyDetail(order)}</Text>}
        </li>
      ))}
    </ol>
  );
}

function Favourites({ items }: { items: { name: string; quantity: number }[] }) {
  return <ol className={css.top}>{items.map((i) => <li key={i.name}><span>{i.name}</span><Text as="span" numeric weight="medium">{i.quantity}×</Text></li>)}</ol>;
}
