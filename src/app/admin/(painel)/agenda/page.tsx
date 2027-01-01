import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Banner, Button, EmptyState, Progress, Text, type IconName } from "uizg";
import { db } from "@/db";
import { readAllZones, readPlan, weekOrders } from "@/db/agenda";
import { addDays, addWeeks, formatDate, formatRange, isoWeek, lisbonNow, weekStart } from "@/lib/dates";
import { awaitsDelivery, dayState, dayStateLabels, type DayState } from "@/lib/delivery";
import { isConfirmed } from "@/lib/credits";
import { parseWeekKey, weekKey } from "@/lib/menu";
import { routeGroups } from "@/lib/route";
import { PageHeader } from "../components/page-header";
import { requireUser } from "@/server/auth";
import styles from "./agenda.module.css";
import { DayMenu } from "./availability";

export const metadata: Metadata = { title: "Agenda" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const look: Record<DayState, { color?: "success" | "warning" | "danger"; variant?: "fill" | "flat"; icon?: IconName }> = {
  aberto: { color: "success", variant: "flat" }, cheio: { color: "warning", variant: "fill" }, fechado: { color: "danger", variant: "flat" }, "sem-entregas": {}, prazo: { icon: "clock" },
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const asked = String((await searchParams).semana ?? "");
  const now = new Date();
  const today = lisbonNow(now).date;
  const current = isoWeek(today);
  const week = (asked.startsWith("20") && parseWeekKey(asked)) || current;
  const from = weekStart(week.year, week.week);
  const to = addDays(from, 6);
  const [orders, plan, zones] = await Promise.all([weekOrders(db, from, to), readPlan(db, from, to), readAllZones(db)]);
  if (!plan) return <Banner color="danger" title="Faltam as regras de entrega" description="Corre npm run db:setup." />;

  const href = (count: number) => `/admin/agenda?semana=${weekKey(addWeeks(week.year, week.week, count))}`;
  const meals = (list: typeof orders) => list.reduce((sum, o) => sum + o.meals, 0);
  /* Só os confirmados. Os outros ocupam lugar no dia e mostram-se à parte. */
  const totals = (all: typeof orders) => {
    const list = all.filter((o) => isConfirmed(o.status));
    return !list.length ? `Sem encomendas${all.length ? " confirmadas" : ""}` : `${plural(list.length, "encomenda", "encomendas")} · ${plural(meals(list), "marmita", "marmitas")}`;
  };

  return (
    <div className={styles.page}>
      <PageHeader title="Agenda"><Button href="/admin/agenda/disponibilidade" variant="ghost" icon="settings">Dias de entrega</Button></PageHeader>
      <div className={styles.week}>
        <div>
          <Text as="h2" size="lg" weight="bold">{formatRange(from, to, true)}</Text>
          {orders.length > 0 && <Text tone="muted">{totals(orders)}</Text>}
        </div>
        <nav aria-label="Semanas" className={styles.nav}>
          <Button icon="chevronLeft" aria-label="Semana anterior" href={href(-1)} />
          <Button href="/admin/agenda" active={weekKey(week) === weekKey(current)}>Esta semana</Button>
          <Button icon="chevronRight" aria-label="Semana seguinte" href={href(1)} />
        </nav>
      </div>

      {!orders.length && (
        <EmptyState size="sm" icon="calendarDays" title="Sem encomendas nesta semana" description="Os pedidos aparecem no seu dia de entrega. Em cada dia podes mudar a capacidade ou fechar as entregas."
          actions={to >= today && <Button href="/admin/pedidos/novo" icon="plus">Novo pedido</Button>} />
      )}
      <ol className={styles.days}>
        {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((date) => {
          const list = orders.filter((o) => o.date === date);
          const day = dayState(date, plan, list.length, now);
          const created = list.filter((o) => o.status === "criado").length;
          const stranded = date >= today && day.closed ? list.filter((o) => awaitsDelivery(o.status)).length : 0;
          const reminders = date === addDays(today, 1) ? list.filter((o) => o.status !== "criado" && awaitsDelivery(o.status) && !o.reminded).length : 0;
          const groups = routeGroups(list.filter((o) => isConfirmed(o.status)).map((o) => ({ ...o, routePosition: null })), zones);
          const opens = addDays(date, -plan.rules.horizonDays);
          return (
            <li key={date} className={styles.day} data-today={date === today || undefined}>
              <div className={styles.date}>
                <Link href={`/admin/agenda/${date}`} aria-current={date === today ? "date" : undefined}>{formatDate(date)}</Link>
                <div className={styles.badges}>
                  {date === today && <Badge variant="fill" color="primary">Hoje</Badge>}
                  <Badge {...look[day.state]}>{dayStateLabels[day.state]}{day.closed && day.note && `: ${day.note}`}</Badge>
                </div>
              </div>
              {/* Um dia parado fica numa linha só: a etiqueta já diz tudo. */}
              <div className={styles.load} hidden={!list.length && !day.capacity}>
                {(list.length > 0 || day.capacity === 0) && <Text weight="medium">{totals(list)}</Text>}
                {day.capacity > 0 && (
                  <div className={styles.bar}>
                    <Progress value={list.length} max={day.capacity} color={list.length >= day.capacity ? "warning" : "primary"} label={`Ocupação de ${formatDate(date)}`} />
                    <Text size="sm" tone="muted" numeric>{list.length} de {plural(day.capacity, "encomenda", "encomendas")}</Text>
                  </div>
                )}
              </div>
              <div className={styles.info}>
                {groups.length > 0 && <Text size="sm">{groups.map((g) => `${g.name} ${g.orders.length}`).join(" · ")}</Text>}
                {created > 0 && <Text size="sm" className={styles.warn}>{created} por confirmar</Text>}
                {reminders > 0 && <Text size="sm" className={styles.warn}>{reminders === 1 ? "Falta enviar 1 lembrete" : `Faltam enviar ${reminders} lembretes`}</Text>}
                {day.state === "aberto" && opens > today && <Text size="sm" tone="muted">Abre na loja a {formatRange(opens, opens)}</Text>}
              </div>
              {date >= today && <div className={styles.menu}><DayMenu date={date} today={today} state={day.state} usual={day.usual} special={day.special} capacity={day.capacity} /></div>}
              {stranded > 0 && <div className={styles.stranded}><Banner color="warning" title={`${plural(stranded, "pedido", "pedidos")} num dia sem entregas`} description="Combina com cada cliente e muda a data no pedido." /></div>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
