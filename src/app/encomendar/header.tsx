import Link from "next/link";
import { Suspense } from "react";
import { Text } from "uizg";
import { currentCustomer } from "@/server/customer";
import { getSettings } from "@/server/settings";
import { whatsappMode } from "@/server/whatsapp";
import { CustomerBar } from "./customer-bar";
import styles from "./encomendar.module.css";

async function Customer({ whatsapp }: { whatsapp: string }) {
  const me = await currentCustomer();
  return <CustomerBar me={me} login={whatsappMode() !== "desligado"} whatsapp={whatsapp} />;
}

export async function ShopHeader() {
  const { shop, contacts } = await getSettings();
  return (
    <header className={styles.header}>
      <Link href="/" className={styles.brand} aria-label="Bué FIT!, página inicial">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/logo.png" alt="" width={56} height={56} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/wordmark.png" alt="" className={styles.wordmark} />
      </Link>
      <Text size="sm" tone="muted" className={styles.tagline}>{shop.tagline}</Text>
      <Suspense fallback={null}><Customer whatsapp={contacts.whatsapp} /></Suspense>
    </header>
  );
}
