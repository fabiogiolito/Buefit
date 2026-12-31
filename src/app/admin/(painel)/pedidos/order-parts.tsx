import { Banner, Text } from "uizg";
import { Price } from "@/app/encomendar/price";
import type { ViewLine } from "@/db/orders";
import { formatEuro } from "@/lib/format";
import { itemTitle, type OrderAmounts } from "@/lib/orders";
import styles from "./pedidos.module.css";

/* O que a leitura de um pedido e o formulário mostram da mesma maneira. */

export const LineText = ({ line }: { line: ViewLine }) => (
  <div>
    <Text weight="medium">{itemTitle(line)}{line.sizeName && ` · ${line.sizeName}`}</Text>
    <Text size="sm" tone="muted">{line.kind === "poke" ? line.description : line.categoryName} · <Price cents={line.unitPriceCents} mine={line.unitPriceCents - line.customerDiscountCents} /> cada</Text>
  </div>
);

export const LinePrice = ({ line }: { line: ViewLine }) => (
  <Text numeric weight="medium" style={{ textAlign: "end" }}><Price cents={line.unitPriceCents * line.quantity} mine={(line.unitPriceCents - line.customerDiscountCents) * line.quantity} /></Text>
);

/* As linhas de uma <dl>, do subtotal ao que falta cobrar. Os descontos a zero não aparecem. */
export function AmountRows({ amounts, creditCents, receivedCents, dueCents, creditsLabel = "Créditos" }: { amounts: OrderAmounts; creditCents: number; receivedCents: number; dueCents: number; creditsLabel?: string }) {
  return (
    <>
      <dt>Subtotal</dt><dd>{formatEuro(amounts.subtotalCents)}</dd>
      {amounts.customerDiscountPercent > 0 && <><dt>Desconto do cliente ({amounts.customerDiscountPercent}%)</dt><dd>{formatEuro(-amounts.customerDiscountCents)}</dd></>}
      {amounts.packDiscountCents > 0 && (
        <>
          <dt>Desconto de pacotes{amounts.packs.length > 0 && <Text size="sm" tone="muted">{amounts.packs.map((p) => `${p.label}: ${p.packs.join(" + ")}`).join(" · ")}</Text>}</dt>
          <dd>{formatEuro(-amounts.packDiscountCents)}</dd>
        </>
      )}
      {amounts.manualDiscountCents > 0 && <><dt>Desconto manual</dt><dd>{formatEuro(-amounts.manualDiscountCents)}</dd></>}
      <dt>Taxa de entrega</dt><dd>{formatEuro(amounts.feeCents)}</dd>
      <dt className={styles.grand}>Total</dt><dd className={styles.grand}>{formatEuro(amounts.totalCents)}</dd>
      {creditCents > 0 && <><dt>{creditsLabel}</dt><dd>{formatEuro(-creditCents)}</dd></>}
      {receivedCents > 0 && <><dt>Já recebido</dt><dd>{formatEuro(-receivedCents)}</dd></>}
      {(creditCents > 0 || receivedCents > 0) && <><dt>Falta cobrar</dt><dd>{formatEuro(dueCents)}</dd></>}
    </>
  );
}

export const ErasedCustomer = () => <Banner title="Cliente apagado" description="O nome, o telemóvel, a morada e as notas deste pedido foram apagados." />;
