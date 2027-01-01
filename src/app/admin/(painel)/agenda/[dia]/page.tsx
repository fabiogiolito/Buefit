import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Banner, Button } from "uizg";
import { db } from "@/db";
import { dayOrders, readAllZones, readPlan } from "@/db/agenda";
import { dueCents, isConfirmed, messageTotal } from "@/lib/credits";
import { addDays, formatDate, formatTime, isDate, isoWeek, lisbonNow, whenText } from "@/lib/dates";
import { awaitsDelivery, dayState } from "@/lib/delivery";
import { formatEuro, orderNumber, whatsappUrl } from "@/lib/format";
import { weekKey } from "@/lib/menu";
import { fillMessage } from "@/lib/messages";
import { itemsSummary, mapUrl } from "@/lib/route";
import { siteUrl } from "@/lib/site-url";
import { requireUser } from "@/server/auth";
import { noticesLive, sendOverdueNotices } from "@/server/notices";
import { getPaymentMethods, readSettings } from "@/server/settings";
import { PageHeader } from "../../components/page-header";
import { PrintButton } from "../../cozinha/kitchen-nav";
import "../../print.css";
import styles from "../agenda.module.css";
import { DayRoute, type Delivery } from "./day-route";

export const metadata: Metadata = { title: "Entregas do dia" };

type Props = { params: Promise<{ dia: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Page({ params, searchParams }: Props) {
  await requireUser();
  await sendOverdueNotices();
  const { dia: date } = await params;
  if (!isDate(date) || !date.startsWith("20")) notFound(); // o estado 404 vem de src/proxy.ts
  const view = (await searchParams).vista === "estafeta" ? "estafeta" : "preparar";
  const [orders, plan, zones, methods, { messages, notices }] = await Promise.all([dayOrders(db, date), readPlan(db, date, date), readAllZones(db), getPaymentMethods(), readSettings(db)]);
  const today = lisbonNow().date;

  const deliveries = orders.map((o): Delivery => {
    const name = o.name.trim();
    const day = formatDate(date);
    const message = fillMessage(messages.reminder, {
      numero: orderNumber(o.reference), nome: name, link: `${siteUrl}/pedido/${o.token}`, data: day, total: formatEuro(messageTotal(o)), quando: whenText(date, today),
    });
    const sent = o.reminderSentAt && lisbonNow(o.reminderSentAt).date;
    return {
      id: o.id, reference: o.reference, status: o.status, name: name || "Sem nome", phone: o.phone, zoneId: o.zoneId, zoneName: o.zoneName, routePosition: o.routePosition,
      address: o.address.trim(), notes: o.notes, internalNotes: o.internalNotes, summary: itemsSummary(o.items),
      totalCents: o.totalCents, creditCents: o.creditCents, receivedCents: o.receivedCents, dueCents: dueCents(o), paymentStatus: o.paymentStatus, hasMethod: o.paymentMethodId !== null, methodName: o.methodName, paidOn: o.paidAt && lisbonNow(o.paidAt).date,
      mapUrl: o.address.trim() ? mapUrl(o.address.trim(), o.zoneName) : null,
      reminderUrl: o.phone && date >= today && isConfirmed(o.status) && awaitsDelivery(o.status) ? whatsappUrl(o.phone, message) : null,
      dispatched: o.dispatchedAt && `A caminho desde as ${formatTime(o.dispatchedAt)}`,
      canDispatch: date === today && !o.dispatchedAt && isConfirmed(o.status) && o.status !== "entregue",
      notice: o.notice.state && { state: o.notice.state, error: o.notice.error }, willNotify: o.notice.willNotify,
      reminder: o.reminderSentAt && `Lembrete enviado ${sent === today ? "" : sent === addDays(today, -1) ? "ontem " : `a ${sent!.slice(8)}/${sent!.slice(5, 7)} `}às ${formatTime(o.reminderSentAt)}${o.reminderBy ? ` por ${o.reminderBy}` : ""}`,
    };
  });

  const state = plan && dayState(date, plan, orders.length);
  const stranded = date >= today && state?.closed ? orders.filter((o) => awaitsDelivery(o.status)).length : 0;
  const href = (to: string) => `/admin/agenda/${to}${view === "estafeta" ? "?vista=estafeta" : ""}`;
  const relative = date === today ? "Hoje, " : date === addDays(today, 1) ? "Amanhã, " : "";

  return (
    <div className={`${styles.page} print-page`}>
      <div className={`${styles.dayTitle} ${styles.screen}`}>
        <PageHeader title={`${relative}${formatDate(date)}${date.slice(0, 4) !== today.slice(0, 4) ? ` de ${date.slice(0, 4)}` : ""}`} back={{ href: `/admin/agenda?semana=${weekKey(isoWeek(date))}`, label: "Agenda da semana" }}>
          <nav aria-label="Dias" className={styles.nav}>
            <Button icon="chevronLeft" aria-label="Dia anterior" href={href(addDays(date, -1))} />
            <Button icon="chevronRight" aria-label="Dia seguinte" href={href(addDays(date, 1))} />
          </nav>
          <PrintButton />
        </PageHeader>
      </div>
      {stranded > 0 && (
        <div className={styles.screen}>
          <Banner color="warning" title={`Este dia está sem entregas${state?.note ? ` (${state.note})` : ""} e tem ${stranded === 1 ? "1 pedido" : `${stranded} pedidos`}`}
            description="Combina com cada cliente e muda a data no pedido, ou volta a abrir o dia na semana." />
        </div>
      )}
      <DayRoute key={date} notices={!notices.onTheWay ? "desligados" : noticesLive() ? "ligados" : "simulados"} date={date} past={date < today} view={view} deliveries={deliveries.filter((d) => isConfirmed(d.status))} created={deliveries.filter((d) => d.status === "criado")}
        zones={zones} methods={methods.map(({ id, name }) => ({ id, name }))} />
    </div>
  );
}
