import type { AppliedPack } from "@/db/schema";
import { formatEuro } from "@/lib/format";
import styles from "./encomendar.module.css";

/* Usado no carrinho, ao finalizar e na página do pedido. */
export function Totals({ subtotalCents, discountCents, packs, feeCents, zoneName }: {
  subtotalCents: number;
  discountCents: number;
  packs: AppliedPack[];
  feeCents: number | null; // null = zona por escolher
  zoneName?: string;
}) {
  const [pack] = packs;
  return (
    <dl className={styles.totals} data-cart-totals>
      <div><dt>Subtotal</dt><dd>{formatEuro(subtotalCents)}</dd></div>
      {discountCents > 0 && (
        <div className={styles.discount}>
          <dt>{packs.length === 1 ? `Pacote ${pack.label} (${pack.packs.join("+")})` : "Desconto de pacotes"}</dt>
          <dd>−{formatEuro(discountCents)}</dd>
        </div>
      )}
      <div><dt>Entrega{zoneName && ` (${zoneName})`}</dt><dd>{feeCents === null ? "—" : formatEuro(feeCents)}</dd></div>
      <div className={styles.grand}>
        <dt>{feeCents === null ? "Total sem entrega" : "Total"}</dt>
        <dd>{formatEuro(subtotalCents - discountCents + (feeCents ?? 0))}</dd>
      </div>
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
