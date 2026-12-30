import type { Metadata } from "next";
import { shopData } from "@/lib/cart";
import { getActiveMenu, getCatalog } from "@/server/catalog";
import { getPaymentMethods, getSettings, getZones } from "@/server/settings";
import { Shop } from "./shop";

export async function generateMetadata(): Promise<Metadata> {
  const { seo } = await getSettings();
  return {
    title: seo.shopTitle, description: seo.description, alternates: { canonical: "/encomendar" },
    openGraph: { title: seo.shopTitle, description: seo.description, images: [seo.shareImageUrl], locale: "pt_PT", type: "website" },
  };
}

export default async function Page() {
  const [catalog, menu, settings, zones, payments] = await Promise.all([getCatalog(), getActiveMenu(), getSettings(), getZones(), getPaymentMethods()]);
  return (
    <Shop
      shop={shopData(catalog, menu, settings.poke)}
      zones={zones.map(({ id, name, feeCents }) => ({ id, name, feeCents }))}
      texts={settings.shop}
      whatsapp={settings.contacts.whatsapp}
      payments={payments.map((p) => p.name)}
    />
  );
}
