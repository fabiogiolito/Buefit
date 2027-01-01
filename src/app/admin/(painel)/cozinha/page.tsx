import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { Banner, Button, EmptyState } from "uizg";
import { db } from "@/db";
import { readDeliveries } from "@/db/agenda";
import { kitchenOrders } from "@/db/orders";
import { mealSizes } from "@/db/schema";
import { formatDate, isDay, lisbonNow } from "@/lib/dates";
import { nextDelivery } from "@/lib/delivery";
import { orderNumber } from "@/lib/format";
import { kitchenTotals, type Row } from "@/lib/kitchen";
import { orderStatuses, statusLabels } from "@/lib/orders";
import { requireUser } from "@/server/auth";
import "../print.css";
import "./cozinha.css";
import { ClearFilters } from "../components/filter-bar";
import { PageHeader } from "../components/page-header";
import { KitchenNav, PrintButton } from "./kitchen-nav";
import { kitchenHref, parseStatuses } from "./query";

export const metadata: Metadata = { title: "Cozinha" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const params = await searchParams;
  const today = lisbonNow().date;
  const chosen = isDay(params.dia) ? params.dia : null;
  const deliveries = await readDeliveries(db, today, chosen);
  const date = chosen ?? nextDelivery(deliveries, today);
  const statuses = parseStatuses(String(params.estados ?? ""));
  const [all, sizeRows] = await Promise.all([kitchenOrders(db, date), db.select().from(mealSizes).orderBy(asc(mealSizes.position), asc(mealSizes.id))]);
  const totals = kitchenTotals(all.filter((o) => statuses.includes(o.status)));
  const waiting = all.filter((o) => o.status === "criado");
  const included = waiting.filter((o) => statuses.includes(o.status)).length;
  const left = waiting.length - included;

  /* Só os tamanhos usados neste dia, pela ordem do catálogo; um que já lá não esteja vai para o fim. */
  const used = Object.keys(totals.meals?.bySize ?? {});
  const order = (code: string) => sizeRows.findIndex((s) => s.code === code) + 1 || Infinity;
  const sizes = used.sort((a, b) => order(a) - order(b));

  const summary = [
    [totals.orders === 1 ? "Pedido" : "Pedidos", totals.orders],
    ...sizes.map((s) => [`Marmitas ${s}`, totals.meals!.bySize[s]] as const),
    ...(totals.pokeCount ? [["Pokes", totals.pokeCount] as const] : []),
    ...totals.others.map((c) => [c.name, c.total] as const),
  ] as const;

  return (
    <div className="cozinha print-page">
      <PageHeader title="Cozinha"><span className="cozinha-screen"><PrintButton /></span></PageHeader>
      <div className="cozinha-screen">
        <KitchenNav deliveries={deliveries} today={today} date={date} statuses={statuses} />
        {left > 0 && (
          <Banner color="warning" title={left === 1 ? "1 pedido por confirmar não está incluído" : `${left} pedidos por confirmar não estão incluídos`}
            actions={<Button href={kitchenHref(date, ["criado", ...statuses])}>Incluir</Button>} />
        )}
      </div>
      <p className="cozinha-date"><strong>{formatDate(date)} de {date.slice(0, 4)}</strong> <span className="cozinha-paper">Estados: {statuses.map((s) => statusLabels[s].toLowerCase()).join(", ")}</span>{included > 0 && <span>Inclui {included === 1 ? "1 pedido" : `${included} pedidos`} por confirmar</span>}</p>

      {!all.length ? <EmptyState icon="chefHat" title="Sem pedidos para este dia" description="Escolhe outra entrega para ver o que há para produzir." />
        : totals.orders === 0 ? (
        <EmptyState icon="chefHat" title="Nenhum pedido nos estados escolhidos" description={`Há ${all.length === 1 ? "1 pedido" : `${all.length} pedidos`} neste dia noutros estados.`}
          actions={<div className="cozinha-screen"><ClearFilters label="Incluir todos os estados" focus="[data-delivery-picker] select" href={kitchenHref(date, orderStatuses.filter((s) => s !== "cancelado"))} /></div>} />
      ) : (
        <>
          <section>
            <h2>Resumo</h2>
            <dl className="cozinha-summary">{summary.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>
          {totals.notes.length > 0 && (
            <Section title="Notas dos pedidos" note="Podem trazer alergias.">
              <ul className="cozinha-notes">
                {totals.notes.map((n) => (
                  <li key={n.id}><strong>{orderNumber(n.reference)}</strong> {n.notes}{n.internalNotes && <> <em>Equipa: {n.internalNotes}</em></>}</li>
                ))}
              </ul>
            </Section>
          )}
          <Section title="Menu da semana" show={totals.weekly.length > 0}><Totals label="Prato" rows={totals.weekly} sizes={sizes} /></Section>
          <Section title="Personalizadas" show={totals.custom.length > 0}><Totals label="Combinação" rows={totals.custom} sizes={sizes} /></Section>
          <Section title="Ingredientes das personalizadas" show={totals.ingredients.length > 0} note="Doses. Não inclui os pratos do menu da semana.">
            <Totals label="Ingrediente" rows={totals.ingredients} sizes={sizes} />
          </Section>
          <Section title="Pokes" show={totals.pokes.length > 0}>
            <Totals label="Combinação" rows={totals.pokes} />
            <div className="cozinha-parts">{totals.pokeParts.map((part) => <Totals key={part.name} label={part.name} rows={part.rows} />)}</div>
          </Section>
          {totals.others.map((c) => <Section key={c.name} title={c.name}><Totals label="Produto" rows={c.rows} /></Section>)}
        </>
      )}
    </div>
  );
}

function Section({ title, note, show = true, children }: { title: string; note?: string; show?: boolean; children: React.ReactNode }) {
  return show && <section><h2>{title}</h2>{note && <p className="cozinha-note">{note}</p>}{children}</section>;
}

/* Tabela simples, feita no servidor: a do uizg corre no browser, com funções por coluna, e aqui só se lê e imprime. */
function Totals({ label, rows, sizes = [] }: { label: string; rows: Row[]; sizes?: string[] }) {
  return (
    <table>
      <thead><tr><th scope="col">{label}</th>{sizes.map((s) => <th key={s} scope="col">{s}</th>)}<th scope="col">Total</th></tr></thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            <th scope="row">{row.name}{row.detail && <small>{row.detail}</small>}</th>
            {sizes.map((s) => <td key={s}>{row.bySize[s] ?? ""}</td>)}
            <td><strong>{row.total}</strong></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
