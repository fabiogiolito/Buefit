import type { Metadata } from "next";
import Form from "next/form";
import { Button, EmptyState, Input, Text } from "uizg";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { listCustomers, parseCustomerFilters, type CustomerView } from "@/db/customers";
import { zones } from "@/db/schema";
import { lisbonNow } from "@/lib/dates";
import { formatEuro } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { requireUser } from "@/server/auth";
import { ClearFilters } from "../../../components/filter-bar";
import { PageHeader } from "../../../components/page-header";
import css from "../../clientes.module.css";
import { ordersLabel } from "../../query";
import { loadCustomer } from "../load";
import { MergeForm, type Side } from "./merge-form";

export const metadata: Metadata = { title: "Juntar clientes" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const customer = await loadCustomer((await params).id);
  const query = await searchParams;
  const base = `/admin/clientes/${customer.id}`;
  const other = query.com ? await loadCustomer(String(query.com)) : null;

  if (other && other.id !== customer.id) {
    const zoneRows = await db.select({ id: zones.id, name: zones.name }).from(zones).orderBy(asc(zones.id));
    const side = (c: CustomerView): Side => ({
      id: c.id, name: c.name ?? "", company: c.companyName ?? "", discountPercent: c.discountPercent, phones: [c.phone, ...c.oldPhones].map(formatPhone), addresses: c.addresses.map((a) => [a.address, zoneRows.find((z) => z.id === a.zoneId)?.name].filter(Boolean).join(" · ")), notes: c.notes, orders: c.history.length, balanceCents: c.balanceCents, hasCode: !!c.accessCodeAt,
    });
    return (
      <div className={css.page}>
        <PageHeader title="Juntar clientes" back={{ href: base, label: customer.name || "Cliente sem nome" }} />
        <MergeForm sides={[side(customer), side(other)]} back={base} />
      </div>
    );
  }

  const { search } = parseCustomerFilters(query);
  const found = search ? (await listCustomers(db, parseCustomerFilters({ q: search }), lisbonNow().date, 0)).customers.filter((c) => c.id !== customer.id) : [];
  return (
    <div className={css.page}>
      <PageHeader title="Juntar com outro cliente" back={{ href: base, label: customer.name || "Cliente sem nome" }} note="Procura a outra ficha da mesma pessoa." />
      <Form action={`${base}/juntar`} role="search" className={`${css.row} ${css.search}`}>
        <Input name="q" type="search" icon="search" autoComplete="off" aria-label="Procurar o outro cliente" placeholder="Nome, empresa ou telemóvel" defaultValue={search} />
        <Button type="submit">Procurar</Button>
      </Form>
      <div role="status">{search && (found.length ? <Text size="sm" tone="muted">Escolhe o outro registo.</Text> : <EmptyState icon="search" title={`Nenhum outro cliente corresponde a “${search}”`} description="Tenta outra parte do nome, a empresa ou o telemóvel."
        actions={<ClearFilters label="Limpar pesquisa" href={`${base}/juntar`} focus="main [type=search]" />} />)}</div>
      <ul className={css.results}>
        {found.map((c) => (
          <li key={c.id}>
            <Button block href={`${base}/juntar?com=${c.id}`}>{c.name || "Sem nome"}{c.companyName && ` · ${c.companyName}`} · {formatPhone(c.phone)} · {ordersLabel(c.orders)}, {formatEuro(c.totalCents)}</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
