"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Text } from "uizg";
import { CodeLogin } from "@/app/encomendar/code-login";
import { LeaveButton } from "@/app/encomendar/customer-bar";
import { PhoneLogin } from "@/app/encomendar/phone-login";
import { takePlace } from "@/app/encomendar/store";
import styles from "@/app/encomendar/encomendar.module.css";
import { formatPhone } from "@/lib/phone";
import type { Me } from "@/server/customer";

/* `phone`: o envio de códigos por WhatsApp está ligado. */
export function LoginForm({ me, phone, whatsapp }: { me: Me | null; phone: boolean; whatsapp: string }) {
  const router = useRouter();
  const [link, setLink] = useState("");

  /* O link de entrada traz o código depois do #, que o browser não envia a ninguém. Sai logo do endereço. */
  useEffect(() => {
    const read = () => {
      const code = window.location.hash.slice(1);
      if (!code) return;
      window.history.replaceState(null, "", window.location.pathname);
      setLink(code);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const back = () => {
    setLink("");
    router.replace(takePlace());
  };
  if (me && !link) {
    return (
      <section className={styles.box}>
        <Text>Entraste com o número <b className={styles.nowrap}>{formatPhone(me.phone)}</b>.</Text>
        <div className={styles.actions}><Button variant="fill" color="primary" onClick={back}>Continuar</Button><LeaveButton /></div>
      </section>
    );
  }
  return (
    <>
      <Text>Ficas com os teus dados preenchidos e vês os teus créditos. Para encomendar não precisas de entrar.</Text>
      {phone && !link && (
        <section className={styles.box}>
          <h2>Com o teu telemóvel</h2>
          <PhoneLogin whatsapp={whatsapp} onEntered={back} onSkip={back} skipLabel="Continuar sem entrar" />
        </section>
      )}
      <section className={styles.box}>
        <h2>Com o teu código de cliente</h2>
        <CodeLogin key={link} initial={link} whatsapp={whatsapp} onEntered={back} />
      </section>
    </>
  );
}
