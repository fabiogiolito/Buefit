import type { Metadata } from "next";
import { Suspense } from "react";
import { db } from "@/db";
import { anyCredits } from "@/db/credits";
import { isStopped } from "@/db/notices";
import { shopData } from "@/lib/cart";
import { getActiveMenu, getCatalog } from "@/server/catalog";
import { currentCustomer } from "@/server/customer";
import { getDeliveryDays } from "@/server/delivery";
import { getPaymentMethods, getSettings, getZones } from "@/server/settings";
import { asksCode } from "@/server/whatsapp";
import { Checkout } from "./checkout";
import styles from "../encomendar.module.css";

export const metadata: Metadata = { title: "Finalizar encomenda · Bué FIT!", robots: { index: false } };

async function Loaded() {
  const [catalog, menu, settings, zones, payments, days, credits, me] = await Promise.all([getCatalog(), getActiveMenu(), getSettings(), getZones(), getPaymentMethods(), getDeliveryDays(), anyCredits(db), currentCustomer()]); // os dois últimos sem cache
  const { confirmed, onTheWay } = settings.notices;
  const stopped = (confirmed || onTheWay) && !!me && await isStopped(db, me.phone); // sem sessão não se diz
  return (
    <Checkout
      shop={shopData(catalog, menu, settings.poke, me?.discountPercent)}
      zones={zones.map(({ id, name, feeCents }) => ({ id, name, feeCents }))}
      payments={payments.map(({ id, name }) => ({ id, name }))}
      days={days}
      whatsapp={settings.contacts.whatsapp}
      credits={credits}
      me={me}
      confirm={asksCode(settings.login)}
      notices={!confirmed && !onTheWay ? null : stopped ? "parados" : "ligados"}
      note={settings.shop.confirmNote}
    />
  );
}

export default function Page() {
  return (
    <main className={styles.checkout}>
      <h1>Finalizar encomenda</h1>
      <Suspense fallback={<div className={styles.skeleton} role="status" aria-label="A carregar" />}><Loaded /></Suspense>
    </main>
  );
}
