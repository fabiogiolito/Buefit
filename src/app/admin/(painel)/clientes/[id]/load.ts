import "server-only";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db";
import { readSettings } from "@/db/catalog";
import { getCustomer } from "@/db/customers";
import { toId } from "@/db/orders";
import { lisbonNow } from "@/lib/dates";

/* O cliente do URL. O endereço de um registo que foi junto a outro segue para o que ficou. */
export async function loadCustomer(param: string) {
  const id = toId(Number(param));
  const customer = id && await getCustomer(db, id, lisbonNow().date, (await readSettings(db)).customers.inactiveDays);
  if (!customer) notFound();
  if (customer.mergedInto !== null) redirect(`/admin/clientes/${customer.mergedInto}`);
  return customer;
}
