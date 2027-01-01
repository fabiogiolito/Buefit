import { Banner, Button, Card, DataList, DataListItem, Icon, Text } from "uizg";
import type { OrderView } from "@/db/orders";
import { fullDate } from "@/lib/dates";
import { missedDiscount } from "@/lib/orders";
import { formatPhone } from "@/lib/phone";
import { AmountRows, ErasedCustomer, LinePrice, LineText } from "../order-parts";
import list from "../pedidos.module.css";
import styles from "./pedido.module.css";

/* O pedido em leitura: nenhum campo, e só o que está preenchido. */
export function OrderSummary({ order }: { order: OrderView }) {
  const { erased, lines } = order;
  const missed = missedDiscount(order);
  return (
    <div className={list.form}>
      {order.notes && <Banner color="warning" title="Notas do cliente" description={<span className={styles.written}>{order.notes}</span>} />}
      {missed > 0 && <Banner color="warning" title={`Este número tem ${missed}% de desconto`} description="O pedido foi feito sem confirmar o número. Confirma no WhatsApp que é mesmo o cliente e depois edita o pedido para o aplicar." />}
      <Card title="Itens">
        <ul className={list.lines}>
          {lines.map((line) => (
            <li key={line.id} className={styles.line}>
              <Text weight="bold" numeric>{line.quantity}×</Text>
              <LineText line={line} />
              <LinePrice line={line} />
            </li>
          ))}
        </ul>
        <dl className={`${list.totals} ${styles.amounts}`}><AmountRows {...order} dueCents={order.status === "cancelado" ? null : order.dueCents} /></dl>
      </Card>
      <Card title="Cliente e entrega" trailing={order.customerId && <Button size="sm" icon="user" href={`/admin/clientes/${order.customerId}`}>Ver ficha</Button>}>
        <div className={list.stack}>
          {erased && <ErasedCustomer />}
          <DataList>
            {!erased && (
              <>
                <DataListItem label="Nome">{order.name || "Sem nome"}</DataListItem>
                <DataListItem label="Telemóvel">{formatPhone(order.phone)}</DataListItem>
                {order.companyName && <DataListItem label="Empresa">{order.companyName}</DataListItem>}
              </>
            )}
            <DataListItem label="Dia de entrega">{fullDate(order.deliveryDate)}</DataListItem>
            {!erased && <DataListItem label="Morada" className={styles.written}>{order.address.trim() || <span className={styles.missing}><Icon name="alertTriangle" /> Falta a morada</span>}</DataListItem>}
            <DataListItem label="Zona">{order.zoneName}</DataListItem>
            {order.useCredits && !erased && <DataListItem label="Créditos">Quer usar os créditos neste pedido</DataListItem>}
            {order.internalNotes && <DataListItem label="Notas internas" className={styles.written}>{order.internalNotes}</DataListItem>}
          </DataList>
        </div>
      </Card>
    </div>
  );
}
