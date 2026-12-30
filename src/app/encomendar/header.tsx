import Link from "next/link";
import { Suspense } from "react";
import { Text } from "uizg";
import { currentCustomer } from "@/server/customer";
import { getSettings } from "@/server/settings";
import { CustomerBar } from "./customer-bar";
import styles from "./encomendar.module.css";

async function Customer() {
  return <CustomerBar me={await currentCustomer()} />;
}

export async function ShopHeader() {
  const { shop } = await getSettings();
  return (
    <header className={styles.header}>
      <Link href="/" className={styles.brand} aria-label="Bué FIT!, página inicial">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/logo.png" alt="" width={56} height={56} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/wordmark.png" alt="" className={styles.wordmark} />
      </Link>
      <Text size="sm" tone="muted" className={styles.tagline}>{shop.tagline}</Text>
      <Suspense fallback={null}><Customer /></Suspense>
    </header>
  );
}
