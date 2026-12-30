import type { AppliedPack } from "@/db/schema";
import { formatEuro } from "@/lib/format";
import { Price } from "./price";
import styles from "./encomendar.module.css";

/* Usado no carrinho, ao finalizar e na página do pedido. */
export function Totals({ subtotalCents, discountCents, customerDiscountCents = 0, manualDiscountCents = 0, packs, feeCents, zoneName, creditCents = 0 }: {
  subtotalCents: number; // a preços normais
  discountCents: number; // o desconto todo
  customerDiscountCents?: number; // a parte do cliente, já incluída em discountCents: vê-se no subtotal, sem linha própria
  manualDiscountCents?: number; // a parte dada pela equipa, já incluída em discountCents
  packs: AppliedPack[];
  feeCents: number | null; // null = zona por escolher
  zoneName?: string;
  creditCents?: number; // créditos já descontados, na página do pedido
}) {
  const [pack] = packs;
  const totalCents = subtotalCents - discountCents + (feeCents ?? 0);
  const packDiscountCents = discountCents - customerDiscountCents - manualDiscountCents;
  return (
    <dl className={styles.totals} data-cart-totals>
      <div><dt>Subtotal</dt><dd><Price cents={subtotalCents} mine={subtotalCents - customerDiscountCents} /></dd></div>
      {packDiscountCents > 0 && (
        <div className={styles.discount}>
          <dt>{packs.length === 1 ? `Pacote ${pack.label} (${pack.packs.join("+")})` : "Desconto de pacotes"}</dt>
          <dd>−{formatEuro(packDiscountCents)}</dd>
        </div>
      )}
      {manualDiscountCents > 0 && <div className={styles.discount}><dt>Desconto</dt><dd>−{formatEuro(manualDiscountCents)}</dd></div>}
      <div><dt>Entrega{zoneName && ` (${zoneName})`}</dt><dd>{feeCents === null ? "—" : formatEuro(feeCents)}</dd></div>
      <div className={styles.grand}>
        <dt>{feeCents === null ? "Total sem entrega" : "Total"}</dt>
        <dd>{formatEuro(totalCents)}</dd>
      </div>
      {creditCents > 0 && (
        <>
          <div className={styles.discount}><dt>Créditos</dt><dd>−{formatEuro(creditCents)}</dd></div>
          <div className={styles.grand}>{creditCents < totalCents ? <><dt>Valor a pagar</dt><dd>{formatEuro(totalCents - creditCents)}</dd></> : <dt>Pago com créditos</dt>}</div>
        </>
      )}
    </dl>
  );
}

/* Preço da linha: com desconto do cliente, um só par de preços; sem ele, o suplemento à parte. */
export function LinePrice({ line: { unitPriceCents, extraCents, customerDiscountCents, quantity } }: { line: { unitPriceCents: number; extraCents: number; customerDiscountCents: number; quantity: number } }) {
  if (customerDiscountCents > 0) return <span className={styles.linePrice}><Price cents={unitPriceCents * quantity} mine={(unitPriceCents - customerDiscountCents) * quantity} /></span>;
  return (
    <span className={styles.linePrice}>
      {formatEuro((unitPriceCents - extraCents) * quantity)}
      {extraCents > 0 && <small> +{formatEuro(extraCents * quantity)}</small>}
    </span>
  );
}
