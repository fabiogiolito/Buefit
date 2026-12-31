"use client";

import { useId, useState } from "react";
import { Button, Icon } from "uizg";
import { lineKey, type ShopZone } from "@/lib/cart";
import { formatEuro } from "@/lib/format";
import { CartNotices, type Cart } from "../cart-panel";
import { cart } from "../store";
import { LinePrice, totalRows } from "../totals";
import styles from "../encomendar.module.css";
import css from "./finalizar.module.css";

/* O resumo da encomenda. No telemóvel começa recolhido, mas os avisos ficam sempre à vista. */
export function Summary({ current, zone, totalCents }: { current: Cart; zone: ShopZone | null; totalCents: number }) {
  const [open, setOpen] = useState(false);
  const table = useId();
  return (
    <section className={`${styles.box} ${css.summary}`}>
      <div className={css.head}>
        <h2>A tua encomenda</h2>
        <Button href="/encomendar" size="sm" icon="pencil" aria-label="Alterar a encomenda">Alterar</Button>
      </div>
      <button type="button" className={css.toggle} aria-expanded={open} aria-controls={table} onClick={() => setOpen(!open)}>
        <span>{current.count} {current.count === 1 ? "item" : "itens"}</span><b>{formatEuro(totalCents)}</b><Icon name="chevronDown" />
      </button>
      <CartNotices current={current} />
      <table id={table} className={css.table} data-open={open}>
        <caption className="visually-hidden">Resumo da encomenda</caption>
        <thead className="visually-hidden"><tr><th scope="col">Quantidade</th><th scope="col">Item</th><th scope="col">Preço</th></tr></thead>
        <tbody>
          {current.saved.map((line) => {
            const key = lineKey(line.ref);
            const now = current.lines.find((l) => l.key === key);
            return now ? (
              <tr key={key}>
                <td>{now.quantity} ×</td>
                <td><b>{now.name}</b>{now.sizeName && ` (${now.sizeName})`}{now.description && <small>{now.description}</small>}</td>
                <td><LinePrice line={now} /></td>
              </tr>
            ) : (
              <tr key={key} className={css.gone}>
                <td>{line.quantity} ×</td>
                <td><s>{line.seen.name}</s><small className={styles.error}>Já não está disponível</small></td>
                <td><Button size="sm" variant="ghost" aria-label={`Remover ${line.seen.name}`} onClick={() => cart.set(cart.get().filter((l) => lineKey(l.ref) !== key))}>Remover</Button></td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          {totalRows({ ...current.totals, feeCents: zone?.feeCents ?? null, zoneName: zone?.name }).map(({ label, value, kind }) => (
            <tr key={label} className={kind && css[kind]}><th scope="row" colSpan={2}>{label}</th><td>{value}</td></tr>
          ))}
        </tfoot>
      </table>
    </section>
  );
}
