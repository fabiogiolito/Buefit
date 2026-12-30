import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Button, EmptyState, Icon, Text } from "uizg";
import { db } from "@/db";
import { readSettings } from "@/db/catalog";
import { CUSTOMERS_PAGE, listCustomers, parseCustomerFilters, type CustomerSort, type CustomerStats } from "@/db/customers";
import { formatDate, lisbonNow } from "@/lib/dates";
import { formatEuro } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { requireUser } from "@/server/auth";
import { getPaymentMethods, readSettingsForEdit } from "@/server/settings";
import css from "./clientes.module.css";
import { GrantCredits } from "./credit-drawer";
import { CustomerFilters, InactiveDays } from "./customer-filters";
import { customersHref, frequency, inactiveLabel, ordersLabel, waitingLabel } from "./query";

export const metadata: Metadata = { title: "Clientes" };

const columns: { sort: CustomerSort; label: string; ascendingFirst?: boolean }[] = [
  { sort: "ultima", label: "Última compra" }, { sort: "encomendas", label: "Encomendas" }, { sort: "valor", label: "Valor acumulado" }, { sort: "frequencia", label: "Frequência", ascendingFirst: true },
];

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const filters = parseCustomerFilters(await searchParams);
  const today = lisbonNow().date;
  const [{ customers: { inactiveDays } }, { versions }, methods] = await Promise.all([readSettings(db), readSettingsForEdit(), getPaymentMethods()]);
  const { counts, customers } = await listCustomers(db, filters, today, inactiveDays);
  const total = filters.only === "inativos" ? counts.inactive : filters.only === "creditos" ? counts.credits : counts.all;
  const pages = Math.ceil(total / CUSTOMERS_PAGE);

  return (
    <div className={css.page}>
      <div className={css.row}>
        <Text size="title" as="h1">Clientes</Text>
        <GrantCredits methods={methods.map(({ id, name }) => ({ id, name }))} today={today} />
      </div>
      <CustomerFilters filters={filters} counts={counts} />
      <InactiveDays key={versions.customers} days={inactiveDays} version={versions.customers} />
      <Text size="sm" tone="muted" role="status">{total === 1 ? "1 cliente" : `${total} clientes`}{filters.search && ` para “${filters.search}”`}. Só contam os pedidos recebidos e não arquivados.</Text>

      {customers.length === 0 ? (
        <EmptyState title={filters.search || filters.only || filters.page > 1 ? "Nenhum cliente corresponde" : "Ainda sem clientes"}
          actions={(filters.search || filters.only || filters.page > 1) && <Button href="/admin/clientes">Ver todos</Button>} />
      ) : (
        <>
          <div className={css.frame}>
            <table className={css.table}>
              <caption className="visually-hidden">Clientes</caption>
              <thead>
                <tr>
                  <th scope="col">Cliente</th>
                  {columns.map(({ sort, label, ascendingFirst }) => {
                    const current = filters.sort === sort;
                    const ascending = current ? !filters.ascending : !!ascendingFirst;
                    return (
                      <th key={sort} scope="col" className={sort === "ultima" ? undefined : css.number} aria-sort={current ? (filters.ascending ? "ascending" : "descending") : undefined}>
                        <Link href={customersHref(filters, { sort, ascending })} scroll={false}>{label}{current && <> <Icon name={filters.ascending ? "arrowUp" : "arrowDown"} /></>}</Link>
                      </th>
                    );
                  })}
                  <th scope="col" className={css.number}>Créditos</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id}>
                    <th scope="row"><Link href={`/admin/clientes/${c.id}`}>{c.name || "Sem nome"}</Link><Text size="sm" tone="muted">{formatPhone(c.phone)}</Text></th>
                    <td><LastOrder customer={c} /></td>
                    <td className={css.number}>{c.orders}{c.orders === 0 && c.waiting > 0 && <Text size="sm" tone="muted">{waitingLabel(c.waiting)}</Text>}</td>
                    <td className={css.number}>{formatEuro(c.totalCents)}</td>
                    <td className={css.number}>{frequency(c.everyDays)}</td>
                    <td className={css.number}>{c.balanceCents ? formatEuro(c.balanceCents) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className={css.cards}>
              {customers.map((c) => (
                <li key={c.id}>
                  <Link href={`/admin/clientes/${c.id}`} className={css.card}>
                    <strong>{c.name || "Sem nome"}</strong><span>{formatEuro(c.totalCents)}</span>
                    <Text as="span" size="sm" tone="muted">{c.lastDate ? `Última compra: ${formatDate(c.lastDate, "numeric")}` : "Sem compras"}</Text>
                    <Text as="span" size="sm" tone="muted">{ordersLabel(c.orders)}</Text>
                    {c.balanceCents > 0 && <Text as="span" size="sm" className={css.wide}>{formatEuro(c.balanceCents)} em créditos</Text>}
                    {c.inactive && <span className={css.wide}><Badge color="warning" variant="flat" icon="clock">{inactiveLabel(c.daysSince!)}</Badge></span>}
                    {c.orders === 0 && c.waiting > 0 && <Text as="span" size="sm" className={css.wide}>{waitingLabel(c.waiting)}</Text>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          {pages > 1 && (
            <nav aria-label="Páginas" className={css.pages}>
              {filters.page > 1 && <Button icon="chevronLeft" href={customersHref(filters, { page: filters.page - 1 })}>Anterior</Button>}
              <Text tone="muted">Página {filters.page} de {pages}</Text>
              {filters.page < pages && <Button trailingIcon="chevronRight" href={customersHref(filters, { page: filters.page + 1 })}>Seguinte</Button>}
            </nav>
          )}
        </>
      )}
    </div>
  );
}

function LastOrder({ customer: c }: { customer: CustomerStats }) {
  return (
    <>
      {c.lastDate ? formatDate(c.lastDate, "numeric") : "—"}
      {c.inactive && <div><Badge color="warning" variant="flat" icon="clock">{inactiveLabel(c.daysSince!)}</Badge></div>}
    </>
  );
}
