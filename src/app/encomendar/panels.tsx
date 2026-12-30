"use client";

import { Banner, Button, Text } from "uizg";
import type { ShopData, CartRef } from "@/lib/cart";
import { formatDate } from "@/lib/dates";
import { formatEuro } from "@/lib/format";
import { groupKey, unitPrice } from "@/lib/pricing";
import { DietNote, fadedClass } from "./diet-filter";
import { flyToCart } from "./motion";
import styles from "./encomendar.module.css";

export type Add = (ref: CartRef) => void;
type PanelProps = { shop: ShopData; active: string[]; add: Add };
export type Category = ShopData["categories"][number];

export const groupOf = (shop: ShopData, categoryId: number, sizeId: number | null = null) =>
  shop.priceGroups.find((g) => groupKey(g) === groupKey({ categoryId, sizeId }));
export const weight = (size: ShopData["sizes"][number]) => (size.weightGrams ? `${size.weightGrams}g` : "");

/* Tamanhos à venda numa categoria, com o preço unitário. */
export const sizesOf = (shop: ShopData, category: Category | undefined) => shop.sizes.flatMap((size) => {
  const group = category && groupOf(shop, category.id, size.id);
  return group ? [{ ...size, tiers: group.tiers, priceCents: unitPrice(group.tiers)! }] : [];
});

/* Uma categoria de itens simples: sobremesas, sopas, sumos… closed: à vista, mas já não se pode pedir. */
export function SimpleSection({ category, shop, active, add, closed }: PanelProps & { category: Category; closed?: boolean }) {
  const group = groupOf(shop, category.id);
  if (!group || !category.items.length) return null;
  const packs = group.tiers.filter((t) => t.quantity > 1);
  return (
    <section className={styles.section}>
      <h2>{category.name}</h2>
      {category.description && <Text tone="muted">{category.description}</Text>}
      {packs.length > 0 && <Text size="sm" tone="muted">Pacotes: {packs.map((t) => `${t.quantity} por ${formatEuro(t.priceCents)}`).join(" · ")}</Text>}
      <ul className={styles.simple}>
        {category.items.map((item) => {
          const price = formatEuro(unitPrice(group.tiers)! + item.extraCents);
          return (
            <li key={item.id} className={fadedClass(item.violates, active)}>
              <div>
                <b>{item.name}</b><DietNote violates={item.violates} active={active} diets={shop.diets} />
                {item.description && <p>{item.description}</p>}
              </div>
              <span>{price}</span>
              <Button icon="plus" variant="fill" color="primary" disabled={closed} aria-label={`Adicionar ${item.name}, ${price}`} onClick={(e) => {
                add(category.weekly ? { kind: "simples", itemId: item.id } : { kind: "simples", productId: item.id });
                flyToCart(e.currentTarget.closest("li"));
              }} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* closed: já não há nenhum dia de entrega dentro do intervalo deste menu. */
export function WeekPanel({ shop, active, add, lead, emptyText, closed, onBuild }: PanelProps & { lead: string; emptyText: string; closed: boolean; onBuild: (() => void) | null }) {
  const week = shop.categories.find((c) => c.kind === "semanal");
  const sizes = sizesOf(shop, week);
  return (
    <>
      {week && week.items.length > 0 && sizes.length > 0 ? (
        <section className={styles.section}>
          <h2 className="visually-hidden">{week.name}</h2>
          <div className={styles.weekHead}>
            <p className={styles.lead}>{lead}</p>
            {shop.menu && !closed && <Text>Este menu entrega-se até <b>{formatDate(shop.menu.endsOn)}</b>.</Text>}
            <Text size="sm" tone="muted">{sizes.map((s, i) => <span key={s.id}>{i > 0 && " · "}<b>{s.code}</b> {weight(s)}: {formatEuro(s.priceCents)}</span>)}</Text>
          </div>
          {closed && <MenuClosed endsOn={shop.menu?.endsOn} />}
          <ol className={styles.week}>
            {week.items.map((item, i) => (
              <li key={item.id} className={fadedClass(item.violates, active)}>
                <span className={styles.number} aria-hidden>{String(i + 1).padStart(2, "0")}</span>
                <p>{item.name}{item.extraCents > 0 && <small> +{formatEuro(item.extraCents)}</small>}<DietNote violates={item.violates} active={active} diets={shop.diets} /></p>
                <div className={styles.sizes}>
                  {sizes.map((s) => (
                    <Button key={s.id} disabled={closed} aria-label={`Adicionar marmita ${i + 1}, tamanho ${s.code}, ${formatEuro(s.priceCents + item.extraCents)}`} onClick={(e) => {
                      add({ kind: "semanal", itemId: item.id, sizeId: s.id });
                      flyToCart(e.currentTarget.closest("li"));
                    }}>{s.code}</Button>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <div className={styles.empty}>
          {emptyText && <Text size="lg">{emptyText}</Text>}
          {onBuild && <Button variant="fill" color="primary" onClick={onBuild}>Monta a tua</Button>}
        </div>
      )}
      {shop.categories.filter((c) => c.kind === "simples" && c.weekly).map((c) => <SimpleSection key={c.id} category={c} shop={shop} active={active} add={add} closed={closed} />)}
    </>
  );
}

/* O mesmo aviso no separador do menu, no carrinho e ao finalizar. */
export function MenuClosed({ endsOn, actions }: { endsOn?: string; actions?: React.ReactNode }) {
  return (
    <Banner color="warning" title="Já não há dias de entrega para o menu da semana" actionsPosition="bottom" actions={actions}
      description={`${endsOn ? `Este menu só se entrega até ${formatDate(endsOn)}, e já não há dias livres até lá. ` : ""}O resto da loja continua disponível.`} />
  );
}

export function PacksPanel({ shop, lead, note }: { shop: ShopData; lead: string; note: string }) {
  return (
    <section className={styles.section}>
      <h2>Pacotes</h2>
      <Text tone="muted">{lead}</Text>
      <div className={styles.packs}>
        {shop.categories.filter((c) => c.kind === "semanal" || c.kind === "propria").map((category) => {
          const sizes = sizesOf(shop, category);
          const quantities = [...new Set(sizes.flatMap((s) => s.tiers.map((t) => t.quantity)))].sort((a, b) => a - b);
          return sizes.length > 0 && (
            <table key={category.id}>
              <caption>{category.name}</caption>
              <thead><tr><th scope="col">Quantidade</th>{sizes.map((s) => <th key={s.id} scope="col">{[s.code, weight(s)].filter(Boolean).join(" · ")}</th>)}</tr></thead>
              <tbody>
                {quantities.map((quantity) => (
                  <tr key={quantity}>
                    <th scope="row">{quantity} {quantity === 1 ? "marmita" : "marmitas"}</th>
                    {sizes.map((s) => {
                      const tier = s.tiers.find((t) => t.quantity === quantity);
                      return <td key={s.id}>{tier ? <>{formatEuro(tier.priceCents)}{quantity > 1 && <small>{formatEuro(Math.round(tier.priceCents / quantity))}/un.</small>}</> : "—"}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })}
      </div>
      <Text size="sm" tone="muted" relaxed>{note}</Text>
    </section>
  );
}
