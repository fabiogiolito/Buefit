import { formatEuro } from "@/lib/format";
import styles from "./price.module.css";

/* Para os aria-label e para quem ouve a página. Sem desconto é só o preço. */
export const priceText = (cents: number, mine: number, sign = "") =>
  mine === cents ? sign + formatEuro(cents) : `preço normal ${sign}${formatEuro(cents)}, com desconto ${sign}${formatEuro(mine)}`;

/* O preço normal riscado e o do cliente ao lado, ou um só se forem iguais. `plus` é um suplemento. Também serve o admin. */
export function Price({ cents, mine, plus }: { cents: number; mine: number; plus?: boolean }) {
  const sign = plus ? "+" : "";
  if (mine === cents) return priceText(cents, mine, sign);
  return (
    <span className={styles.pair}>
      <s aria-hidden>{sign}{formatEuro(cents)}</s> <b aria-hidden>{sign}{formatEuro(mine)}</b>
      <span className="visually-hidden">{priceText(cents, mine, sign)}</span>
    </span>
  );
}
