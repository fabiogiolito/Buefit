import { Banner, Card, DataList, DataListItem, Icon, Text } from "uizg";
import Link from "next/link";
import type { ReactNode } from "react";
import type { OrderView } from "@/db/orders";
import { fullDate } from "@/lib/dates";
import { missedDiscount } from "@/lib/orders";
import { formatPhone } from "@/lib/phone";
import { AmountRows, ErasedCustomer, LinePrice, LineText } from "../order-parts";
import list from "../pedidos.module.css";
import styles from "./pedido.module.css";

/* O pedido em leitura: nenhum campo, e só o que está preenchido. */
export function OrderSummary({ order, edit }: { order: OrderView; edit: ReactNode }) {
  const { erased, lines } = order;
  const missed = missedDiscount(order);
  return (
    <div className={list.form}>
      {order.notes && <Banner color="warning" title="Notas do cliente" description={<span className={styles.written}>{order.notes}</span>} />}
      {missed > 0 && <Banner color="warning" title={`Este número tem ${missed}% de desconto`} description="O pedido foi feito sem confirmar o número. Confirma no WhatsApp que é mesmo o cliente e depois edita o pedido para o aplicar." />}
      <Card title="Pedido" trailing={edit}>
        <div className={list.stack}>
          {erased && <ErasedCustomer />}
          <DataList>
            {!erased && (
              <>
                <DataListItem label="Nome">{order.customerId ? <Link href={`/admin/clientes/${order.customerId}`} className={styles.customer}>{order.name || "Sem nome"}<span className="visually-hidden">, ver a ficha</span></Link> : order.name || "Sem nome"}</DataListItem>
                <DataListItem label="Telemóvel">{formatPhone(order.phone)}</DataListItem>
                {order.companyName && <DataListItem label="Empresa">{order.companyName}</DataListItem>}
              </>
            )}
            <DataListItem label="Dia de entrega">{fullDate(order.deliveryDate)}</DataListItem>
            {!erased && <DataListItem label="Morada" className={styles.written}>{order.address.trim() || <span className={styles.missing}><Icon name="alertTriangle" /> Falta a morada</span>}</DataListItem>}
            <DataListItem label="Zona">{order.zoneName}</DataListItem>
            {order.internalNotes && <DataListItem label="Notas internas" className={styles.written}>{order.internalNotes}</DataListItem>}
          </DataList>
        </div>
        <ul className={styles.items} aria-label="Itens">
          {lines.map((line) => (
            <li key={line.id} className={styles.line}>
              <Text weight="bold" numeric>{line.quantity}×</Text>
              <LineText line={line} />
              <LinePrice line={line} />
            </li>
          ))}
        </ul>
        {/* O que falta cobrar está no cartão do pagamento. */}
        <dl className={`${list.totals} ${styles.amounts}`}><AmountRows {...order} dueCents={null} /></dl>
      </Card>
    </div>
  );
}
