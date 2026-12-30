import type { ReactNode } from "react";
import type { AppliedPack } from "@/db/schema";
import { formatEuro } from "@/lib/format";
import { Price } from "./price";
import styles from "./encomendar.module.css";

type Amounts = {
  subtotalCents: number; // a preços normais
  discountCents: number; // o desconto todo
  customerDiscountCents?: number; // a parte do cliente, já incluída em discountCents: vê-se no subtotal, sem linha própria
  manualDiscountCents?: number; // a parte dada pela equipa, já incluída em discountCents
  packs: AppliedPack[];
  feeCents: number | null; // null = zona por escolher
  zoneName?: string;
  creditCents?: number; // créditos já descontados, na página do pedido
};
type Row = { label: string; value?: ReactNode; kind?: "discount" | "grand" };

/* As linhas dos valores, para a lista daqui e para a tabela de finalizar. */
export function totalRows({ subtotalCents, discountCents, customerDiscountCents = 0, manualDiscountCents = 0, packs, feeCents, zoneName, creditCents = 0 }: Amounts): Row[] {
  const [pack] = packs;
  const totalCents = subtotalCents - discountCents + (feeCents ?? 0);
  const packDiscountCents = discountCents - customerDiscountCents - manualDiscountCents;
  const rows: (Row | false)[] = [
    { label: "Subtotal", value: <Price cents={subtotalCents} mine={subtotalCents - customerDiscountCents} /> },
    packDiscountCents > 0 && { label: packs.length === 1 ? `Pacote ${pack.label} (${pack.packs.join("+")})` : "Desconto de pacotes", value: `−${formatEuro(packDiscountCents)}`, kind: "discount" },
    manualDiscountCents > 0 && { label: "Desconto", value: `−${formatEuro(manualDiscountCents)}`, kind: "discount" },
    { label: `Entrega${zoneName ? ` (${zoneName})` : ""}`, value: feeCents === null ? "—" : formatEuro(feeCents) },
    { label: feeCents === null ? "Total sem entrega" : "Total", value: formatEuro(totalCents), kind: "grand" },
    creditCents > 0 && { label: "Créditos", value: `−${formatEuro(creditCents)}`, kind: "discount" },
    creditCents > 0 && (creditCents < totalCents ? { label: "Valor a pagar", value: formatEuro(totalCents - creditCents), kind: "grand" } : { label: "Pago com créditos", kind: "grand" }),
  ];
  return rows.filter((row) => row !== false);
}

/* Usado no carrinho e na página do pedido. */
export function Totals(amounts: Amounts) {
  return (
    <dl className={styles.totals} data-cart-totals>
      {totalRows(amounts).map(({ label, value, kind }) => <div key={label} className={kind && styles[kind]}><dt>{label}</dt>{value && <dd>{value}</dd>}</div>)}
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
