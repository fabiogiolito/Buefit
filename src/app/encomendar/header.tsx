import { Suspense } from "react";
import { currentCustomer } from "@/server/customer";
import { getSettings } from "@/server/settings";
import { Brand } from "../brand";
import { CustomerBar } from "./customer-bar";
import styles from "./encomendar.module.css";

async function Customer() {
  return <CustomerBar me={await currentCustomer()} />;
}

export async function ShopHeader() {
  const { shop } = await getSettings();
  return (
    <header className={styles.header}>
      <Brand tagline={shop.tagline} />
      <Suspense fallback={null}><Customer /></Suspense>
    </header>
  );
}
