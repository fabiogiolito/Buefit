import type { Metadata } from "next";
import { Suspense } from "react";
import { ShopHeader } from "@/app/encomendar/header";
import styles from "@/app/encomendar/encomendar.module.css";
import { currentCustomer } from "@/server/customer";
import { getSettings } from "@/server/settings";
import { whatsappMode } from "@/server/whatsapp";
import { Portuguese } from "../portuguese";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar · Bué FIT!", robots: { index: false, follow: false } };

async function Loaded() {
  const [me, { contacts }] = await Promise.all([currentCustomer(), getSettings()]);
  return <LoginForm me={me} phone={whatsappMode() !== "desligado"} whatsapp={contacts.whatsapp} />;
}

export default function Page() {
  return (
    <Portuguese>
      <ShopHeader />
      <main className={styles.order}>
        <h1>Entrar</h1>
        <Suspense fallback={<div className={styles.skeleton} role="status" aria-label="A carregar" />}><Loaded /></Suspense>
      </main>
    </Portuguese>
  );
}
