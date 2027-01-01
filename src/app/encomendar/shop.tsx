"use client";

import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { Drawer, Icon, TabPanel, Tabs } from "uizg";
import { lineKey, MAX_LINES, mergeLines, menuDaysText, openDays, resolveCart, resolveItem, type CartLine, type CartRef, type ShopData, type ShopZone } from "@/lib/cart";
import type { DeliveryDay } from "@/lib/delivery";
import type { Settings } from "@/db/settings";
import { Builder } from "./builder";
import { CartPanel, GoneDialog, PackNudge, useCart, type CartPanelProps } from "./cart-panel";
import { useDiets } from "./diet-filter";
import { celebratePack, findVisible, reducedMotion, removeClones } from "./motion";
import { groupOf, PacksPanel, SimpleSection, sizesOf, WeekPanel } from "./panels";
import { PokePanel } from "./poke";
import { cart } from "./store";
import styles from "./encomendar.module.css";

const TABS_ID = "loja";

/* O separador está no hash, com os nomes do site antigo: os links existentes continuam a funcionar. */
function subscribeHash(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}
function openTab(value: string) {
  history.replaceState(null, "", `#${value}`);
  window.dispatchEvent(new HashChangeEvent("hashchange")); // replaceState não avisa ninguém
}

type Props = { shop: ShopData; zones: ShopZone[]; days: DeliveryDay[]; texts: Settings["shop"] & { menuEmpty: string }; whatsapp: string; payments: string[] };

export function Shop({ shop, zones, days, texts, whatsapp, payments }: Props) {
  const hash = useSyncExternalStore(subscribeHash, () => location.hash.slice(1), () => "");
  const active = useDiets(shop.diets);
  const current = useCart(shop, zones, days);
  const [drawer, setDrawer] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState<{ cents: number; hideDiscount: boolean } | null>(null);
  const [gone, setGone] = useState<{ open: boolean; what: Parameters<CartPanelProps["onGone"]>[0] | null }>({ open: false, what: null });
  const [said, setSaid] = useState("");

  const poke = shop.categories.find((c) => c.kind === "poke");
  const own = shop.categories.find((c) => c.kind === "propria");
  const extras = shop.categories.filter((c) => c.kind === "simples" && !c.weekly && c.items.length > 0 && groupOf(shop, c.id));
  const hasPoke = !!poke && !!groupOf(shop, poke.id) && Object.values([shop.poke.types, shop.poke.bases, shop.poke.ingredients]).every((list) => list.length > 0);
  const hasBuild = sizesOf(shop, own).length > 0 && shop.ingredientCategories.some((c) => c.ingredients.length > 0);
  const tabs = [
    { value: "week", label: "Menu da semana" },
    ...(hasPoke ? [{ value: "poke", label: "Poke bowls" }] : []),
    ...(extras.length ? [{ value: "extras", label: extras.length > 1 ? `${extras[0].name} e mais` : extras[0].name }] : []),
    ...(hasBuild ? [{ value: "build", label: "Monta a tua" }] : []),
    { value: "pacotes", label: "Pacotes" },
  ];
  const tab = tabs.some((t) => t.value === hash) ? hash : "week";

  /* O uizg traz o separador aberto só até à borda. À esquerda, vê-se que há mais a seguir. */
  useEffect(() => {
    const el = document.getElementById(`${TABS_ID}-tab-${tab}`);
    const list = el?.closest("[role=tablist]");
    if (el && list) list.scrollLeft += el.getBoundingClientRect().left - list.getBoundingClientRect().left - 24;
  }, [tab]);

  /* Pacote desbloqueado: o desconto só entra nos totais quando a animação acaba. */
  useEffect(() => {
    if (!unlocked) return;
    const nudge = unlocked.hideDiscount && (document.querySelector<HTMLElement>("dialog[open] [data-pack-nudge]") ?? findVisible("[data-pack-nudge]"));
    if (nudge) return celebratePack(nudge, () => setUnlocked(null));
    const timer = setTimeout(() => setUnlocked(null), 5000);
    return () => clearTimeout(timer);
  }, [unlocked]);

  /* O Next guarda a página escondida ao navegar: nada pode ficar a meio. */
  useLayoutEffect(() => () => {
    setUnlocked(null);
    setDrawer(false);
    removeClones();
  }, []);

  const increase = (...lines: CartLine[]) => {
    const before = cart.get();
    const after = mergeLines(before, lines);
    const name = lines.length > 1 ? `${lines.length} pratos` : resolveItem(lines[0].ref, shop)?.name ?? lines[0].seen.name;
    /* Tudo ou nada: "Adicionar todos" nunca deixa pratos de fora sem se dar por isso. */
    if (lines.some((line) => !after.some((l) => lineKey(l.ref) === lineKey(line.ref))))
      return setNotice(`Uma encomenda leva no máximo ${MAX_LINES} itens diferentes. Não adicionámos ${name}.`);
    cart.set(after);
    const count = after.reduce((sum, l) => sum + l.quantity, 0);
    const [old, now] = [before, after].map((lines) => resolveCart(lines, shop).totals.packDiscountCents);
    const saving = now > old;
    if (saving) setUnlocked({ cents: now, hideDiscount: !reducedMotion() });
    setSaid(`${name} na encomenda. ${count} ${count === 1 ? "item" : "itens"}.${saving ? " Pacote desbloqueado!" : ""}`);
  };
  const add = (...refs: CartRef[]) => {
    const lines = refs.flatMap((ref) => {
      const item = resolveItem(ref, shop);
      return item ? [{ ref, quantity: 1, seen: { name: item.name, unitPriceCents: item.unitPriceCents } }] : [];
    });
    if (lines.length) increase(...lines);
  };

  const panel = {
    current, shop, zones, texts, whatsapp, payments, unlocked, notice,
    onNotice: setNotice, onGone: (what: Parameters<CartPanelProps["onGone"]>[0]) => setGone({ open: true, what }), onIncrease: increase, onLeave: () => setDrawer(false),
  };

  return (
    <div className={styles.shop}>
      <main className={styles.main}>
        <h1 className="visually-hidden">Encomendar</h1>
        <Tabs id={TABS_ID} aria-label="O que queres encomendar" className={styles.tabs} items={tabs} value={tab} onChange={openTab} />
        <TabPanel tabsId={TABS_ID} value="week" hidden={tab !== "week"}>
          <WeekPanel shop={shop} add={add} lead={texts.weekLead} emptyText={texts.menuEmpty} closed={!openDays(days, true, shop.menu).length} deliveries={menuDaysText(days, shop.menu)} onBuild={hasBuild ? () => openTab("build") : null} />
        </TabPanel>
        {hasPoke && <TabPanel tabsId={TABS_ID} value="poke" hidden={tab !== "poke"}><PokePanel shop={shop} add={add} /></TabPanel>}
        {extras.length > 0 && (
          <TabPanel tabsId={TABS_ID} value="extras" hidden={tab !== "extras"}>
            <p className={styles.lead}>{texts.dessertsLead}</p>
            {extras.map((c) => <SimpleSection key={c.id} category={c} shop={shop} add={add} />)}
          </TabPanel>
        )}
        {hasBuild && <TabPanel tabsId={TABS_ID} value="build" hidden={tab !== "build"}>
          <Builder shop={shop} active={active} add={add} />
        </TabPanel>}
        <TabPanel tabsId={TABS_ID} value="pacotes" hidden={tab !== "pacotes"}><PacksPanel shop={shop} lead={texts.packsLead} note={texts.packsNote} /></TabPanel>
      </main>

      <aside className={styles.side} aria-label="Carrinho"><CartPanel {...panel} /></aside>

      {!drawer && <PackNudge current={current} shop={shop} unlockedCents={unlocked?.cents ?? null} className={`${styles.fixedNudge} ${tab === "build" ? styles.aboveBar : ""}`} />}
      <button type="button" className={styles.fab} data-cart-target onClick={() => setDrawer(true)}>
        <Icon name="shoppingBag" />
        <span className="visually-hidden">Ver encomenda, itens: </span><span className={styles.fabCount}>{current.count}</span>
      </button>
      <Drawer open={drawer} onClose={() => setDrawer(false)} aria-label="Carrinho" className={styles.drawer}>
        {drawer && <CartPanel {...panel} />}
      </Drawer>
      <GoneDialog gone={gone.what} open={gone.open} onClose={() => setGone((g) => ({ ...g, open: false }))} />

      <p className="visually-hidden" role="status">{said}</p>
    </div>
  );
}
