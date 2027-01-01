"use client";

import { useRef } from "react";
import { Banner, Button, CopyButton, Field, Modal, NumberInput, Select, Text } from "uizg";
import { findZone, isWeekly, lineKey, MAX_QUANTITY, openDays, repeatOrder, resolveCart, type CartLine, type ShopData, type ShopZone } from "@/lib/cart";
import type { DeliveryDay } from "@/lib/delivery";
import { formatEuro } from "@/lib/format";
import { customerGroups, packProgress } from "@/lib/pricing";
import { MenuClosed } from "./panels";
import { cart, lastOrder, zoneChoice } from "./store";
import { LinePrice, Totals } from "./totals";
import styles from "./encomendar.module.css";

const PACK_WINDOW = 3; // a quantas marmitas do pacote seguinte começa o aviso

export function useCart(shop: ShopData, zones: ShopZone[], days: DeliveryDay[]) {
  const saved = cart.use();
  const savedZone = zoneChoice.use();
  const zone = findZone(savedZone, zones);
  const resolved = resolveCart(saved, shop);
  const weekly = resolved.lines.some((line) => isWeekly(line.ref));
  const open = openDays(days, weekly, shop.menu);
  return {
    ...resolved, saved, weekly, discounted: shop.discountPercent > 0,
    days: open, // os que servem para tudo o que está no carrinho
    menuClosed: weekly && !open.length && days.some((d) => d.available), // sem os itens do menu da semana já há dias
    zone, zoneGone: savedZone !== "" && !zone, count: saved.reduce((sum, line) => sum + line.quantity, 0),
  };
}
export type Cart = ReturnType<typeof useCart>;

const setQuantity = (key: string, quantity: number) =>
  cart.set(cart.get().flatMap((line) => (lineKey(line.ref) !== key ? [line] : quantity > 0 ? [{ ...line, quantity }] : [])));
export const removeMissing = (current: Cart) => cart.set(cart.get().filter((line) => !current.missing.some((m) => m.key === lineKey(line.ref))));

export const removeWeekly = () => cart.set(cart.get().filter((line) => !isWeekly(line.ref)));

/* O que mudou desde a última visita, sempre pelo preço normal: entrar ou sair não é uma mudança. Também aparece ao finalizar. */
export function CartNotices({ current }: { current: Cart }) {
  const changed = current.lines.flatMap((line) => {
    const seen = current.saved.find((s) => lineKey(s.ref) === line.key)?.seen;
    return seen && seen.unitPriceCents !== line.unitPriceCents ? [{ line, before: seen.unitPriceCents }] : [];
  });
  const accept = () => cart.set(cart.get().map((line) => {
    const now = current.lines.find((l) => l.key === lineKey(line.ref));
    return now ? { ...line, seen: { name: now.name, unitPriceCents: now.unitPriceCents } } : line;
  }));
  return (
    <>
      {changed.length > 0 && (
        <Banner color="warning" title={changed.length === 1 ? "Um preço mudou" : "Alguns preços mudaram"} actionsPosition="bottom"
          description={changed.map(({ line, before }) => (
            <span key={line.key} className={styles.block}>O preço {current.discounted && "normal "}de {line.name}{line.sizeName && ` (${line.sizeName})`} passou de {formatEuro(before)} para {formatEuro(line.unitPriceCents)}.</span>
          ))}
          actions={<Button size="sm" onClick={accept}>Está bem</Button>} />
      )}
      {current.missing.length > 0 && (
        <Banner color="warning" title="Há itens que já não estão disponíveis" description="Remove-os para poderes finalizar." actionsPosition="bottom"
          actions={<Button size="sm" onClick={() => removeMissing(current)}>Remover indisponíveis</Button>} />
      )}
    </>
  );
}

export function ZoneSelect({ zones, current, error }: { zones: ShopZone[]; current: Cart; error?: string }) {
  return (
    <Field label="Zona de entrega" error={!!error} hint={error ?? (current.zoneGone ? "A zona que tinhas escolhido já não está disponível. Escolhe outra." : undefined)}>
      <Select block placeholder="Escolher zona" value={current.zone ? String(current.zone.id) : ""} onChange={(e) => zoneChoice.set(e.target.value)}
        options={zones.map((z) => ({ value: String(z.id), label: `${z.name} — ${formatEuro(z.feeCents)}` }))} />
    </Field>
  );
}

/* Perto de um pacote melhor, ou acabado de desbloquear. */
export function PackNudge({ current, shop, unlockedCents, className }: { current: Cart; shop: ShopData; unlockedCents: number | null; className?: string }) {
  const next = packProgress(current.lines, customerGroups(shop.priceGroups, shop.discountPercent));
  const near = next && next.gap <= PACK_WINDOW && next.extraSavingCents > 0 ? next : null;
  if (unlockedCents === null && !near) return null;
  const done = unlockedCents !== null ? PACK_WINDOW : PACK_WINDOW - near!.gap;
  return (
    <div className={`${styles.nudge} ${unlockedCents !== null ? styles.unlocked : ""} ${className ?? ""}`} data-pack-nudge>
      <p>
        {unlockedCents !== null ? <><b>Pacote desbloqueado!</b> Estás a poupar {formatEuro(unlockedCents)}.</>
          : <>Mais <b>{near!.gap}</b> marmita{near!.gap > 1 && "s"} ({near!.label}) e atinges o <b>pacote de {near!.next}</b> — poupas mais {formatEuro(near!.extraSavingCents)}</>}
      </p>
      <span className={styles.dots} aria-hidden>
        {Array.from({ length: PACK_WINDOW }, (_, i) => <i key={i} className={i < done ? styles.done : undefined}>{i < done && "✓"}</i>)}
      </span>
    </div>
  );
}

type Gone = NonNullable<ReturnType<typeof repeatOrder>["gone"]>;

/* O que ficou de fora ao repetir. Vive fora do carrinho: dentro da gaveta do telemóvel herdava os estilos dela. */
export function GoneDialog({ gone, open, onClose }: { gone: Gone | null; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} hideClose size="sm" title={gone?.title} footer={<Button variant="fill" color="primary" onClick={onClose}>Está bem</Button>}>
      <div className={styles.goneList}>
        {gone?.groups.map((group) => <div key={group.label}><b>{group.label}</b><ul>{group.names.map((name) => <li key={name}>{name}</li>)}</ul></div>)}
        <p>{gone?.rest}</p>
      </div>
    </Modal>
  );
}

export type CartPanelProps = {
  current: Cart;
  shop: ShopData;
  zones: ShopZone[];
  texts: { emptyCart: string };
  whatsapp: string;
  payments: string[];
  unlocked: { cents: number; hideDiscount: boolean } | null;
  notice: string | null;
  onNotice: (notice: string | null) => void;
  onGone: (gone: Gone) => void;
  onIncrease: (line: CartLine) => void;
  onLeave: () => void; // vai para outra página ou outro separador
};

export function CartPanel({ current, shop, zones, texts, whatsapp, payments, unlocked, notice, onNotice, onGone, onIncrease, onLeave }: CartPanelProps) {
  const last = lastOrder.use();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = () => heading.current?.focus({ preventScroll: true }); // quando o botão com o foco desaparece
  const { totals, zone, saved } = current;

  const repeat = () => {
    const { lines, gone } = repeatOrder(last!, shop); // só se oferece com o carrinho vazio
    cart.set(lines);
    onNotice(null);
    focusHeading();
    if (gone) onGone(gone);
  };
  const remove = (key: string) => {
    setQuantity(key, 0);
    focusHeading();
  };

  return (
    <div className={styles.cart}>
      <div className={styles.cartHead}>
        <h2 ref={heading} tabIndex={-1}>A tua encomenda <span className={styles.count} data-cart-target><span className="visually-hidden">, itens: </span>{current.count}</span></h2>
        {saved.length > 0 && <Button size="sm" variant="ghost" onClick={() => { cart.set([]); onNotice(null); focusHeading(); }}>Limpar</Button>}
      </div>

      <div className={styles.cartList}>
        {notice && <Banner color="warning" title={notice} actionsPosition="bottom" actions={<Button size="sm" onClick={() => onNotice(null)}>Está bem</Button>} />}
        <CartNotices current={current} />
        {current.menuClosed && <MenuClosed actions={<Button size="sm" onClick={() => { removeWeekly(); focusHeading(); }}>Remover itens do menu</Button>} />}
        {!saved.length && (
          <div className={styles.empty}>
            <Text tone="muted">{texts.emptyCart}</Text>
            {last && <Button icon="refresh" onClick={repeat}>Repetir a última encomenda</Button>}
          </div>
        )}
        {saved.length > 0 && (
          <ul className={styles.lines}>
            {saved.map((line) => {
              const key = lineKey(line.ref);
              const now = current.lines.find((l) => l.key === key);
              const gone = !now;
              const name = now?.name ?? line.seen.name;
              return (
                <li key={key} className={gone ? styles.gone : undefined}>
                  <div className={styles.lineTop}>
                    <p>{now && <span className={styles.tag}>{now.sizeName ?? now.categoryName}</span>}<b>{name}</b></p>
                    {now && <LinePrice line={now} />}
                  </div>
                  {gone && <p className={styles.goneText}>Já não está disponível</p>}
                  {now?.description && <p className={styles.lineText}>{now.description}</p>}
                  <div className={styles.lineTop}>
                    {now ? (
                      <NumberInput size="sm" focusableStepper itemLabel={name} min={0} max={MAX_QUANTITY} value={line.quantity} className={styles.quantity}
                        onValueChange={(next) => (next === null ? undefined : !next ? remove(key) : next > line.quantity ? onIncrease({ ...line, quantity: next - line.quantity }) : setQuantity(key, next))} />
                    ) : <span />}
                    <Button size="sm" variant="ghost" aria-label={`Remover ${name}`} onClick={() => remove(key)}>Remover</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className={styles.cartFoot}>
        <PackNudge current={current} shop={shop} unlockedCents={unlocked?.cents ?? null} />
        <ZoneSelect zones={zones} current={current} />
        <Totals {...totals} discountCents={unlocked?.hideDiscount ? totals.customerDiscountCents : totals.discountCents} feeCents={saved.length ? zone?.feeCents ?? null : null} />
        {current.lines.length > 0 && !current.missing.length && !current.menuClosed
          ? <Button href="/encomendar/finalizar" onClick={onLeave} variant="fill" color="primary" size="lg" block>Escolher dia e finalizar</Button>
          : <Button disabled variant="fill" color="primary" size="lg" block>Escolher dia e finalizar</Button>}
      </div>

      <div className={styles.cartInfo}>
        <dl>
          {whatsapp && <div><dt>WhatsApp</dt><dd><CopyButton size="sm" variant="ghost" value={whatsapp} copiedLabel="Número copiado" aria-label={`Copiar o número ${whatsapp}`}>{whatsapp}</CopyButton></dd></div>}
          {payments.length > 0 && <div><dt>Pagamento</dt><dd>{payments.join(" · ")}</dd></div>}
        </dl>
      </div>
    </div>
  );
}
