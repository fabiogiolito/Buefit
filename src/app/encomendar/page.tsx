import type { Metadata } from "next";
import { Suspense } from "react";
import { shopData } from "@/lib/cart";
import { getActiveMenu, getCatalog } from "@/server/catalog";
import { getDeliveryDays } from "@/server/delivery";
import { getPaymentMethods, getSettings, getZones } from "@/server/settings";
import { Shop } from "./shop";
import styles from "./encomendar.module.css";

export async function generateMetadata(): Promise<Metadata> {
  const { seo } = await getSettings();
  return {
    title: seo.shopTitle, description: seo.description, alternates: { canonical: "/encomendar" },
    openGraph: { title: seo.shopTitle, description: seo.description, images: [seo.shareImageUrl], locale: "pt_PT", type: "website" },
  };
}

/* Faz-se em cada visita: o menu depende da hora, e os dias de entrega dos pedidos já feitos. */
async function Loaded() {
  const [catalog, menu, settings, zones, payments, days] = await Promise.all([getCatalog(), getActiveMenu(), getSettings(), getZones(), getPaymentMethods(), getDeliveryDays()]);
  return (
    <Shop
      shop={shopData(catalog, menu, settings.poke)}
      zones={zones.map(({ id, name, feeCents }) => ({ id, name, feeCents }))}
      days={days}
      texts={{ ...settings.shop, menuEmpty: settings.homepage.menuEmptyText }}
      whatsapp={settings.contacts.whatsapp}
      payments={payments.map((p) => p.name)}
    />
  );
}

export default function Page() {
  return <Suspense fallback={<div className={styles.shop}><main className={styles.main}><div className={styles.skeleton} role="status" aria-label="A carregar" /></main></div>}><Loaded /></Suspense>;
}
