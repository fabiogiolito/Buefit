import type { AppliedPack } from "@/db/schema";
import { formatEuro } from "@/lib/format";
import styles from "./encomendar.module.css";

/* Usado no carrinho, ao finalizar e na página do pedido. */
export function Totals({ subtotalCents, discountCents, manualDiscountCents = 0, packs, feeCents, zoneName, creditCents = 0 }: {
  subtotalCents: number;
  discountCents: number; // o desconto todo
  manualDiscountCents?: number; // a parte dada pela equipa, já incluída em discountCents
  packs: AppliedPack[];
  feeCents: number | null; // null = zona por escolher
  zoneName?: string;
  creditCents?: number; // créditos já descontados, na página do pedido
}) {
  const [pack] = packs;
  const totalCents = subtotalCents - discountCents + (feeCents ?? 0);
  const packDiscountCents = discountCents - manualDiscountCents;
  return (
    <dl className={styles.totals} data-cart-totals>
      <div><dt>Subtotal</dt><dd>{formatEuro(subtotalCents)}</dd></div>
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

/* Preço da linha, com o suplemento à parte. */
export function LinePrice({ line: { unitPriceCents, extraCents, quantity } }: { line: { unitPriceCents: number; extraCents: number; quantity: number } }) {
  return (
    <span className={styles.linePrice}>
      {formatEuro((unitPriceCents - extraCents) * quantity)}
      {extraCents > 0 && <small> +{formatEuro(extraCents * quantity)}</small>}
    </span>
  );
}
