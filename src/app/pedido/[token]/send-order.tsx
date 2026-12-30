"use client";

import { useEffect } from "react";
import { Button, CopyButton, Text } from "uizg";
import { whatsappUrl } from "@/lib/format";
import styles from "@/app/encomendar/encomendar.module.css";

export function SendOrder({ number, token, message, whatsapp }: { number: string; token: string; message: string; whatsapp: string }) {
  const url = whatsapp && whatsappUrl(whatsapp, message);

  /* Uma só tentativa por pedido. O browser pode bloqueá-la: o caminho principal é o botão. */
  useEffect(() => {
    if (!url) return;
    try {
      const key = `buefit-whatsapp-${token}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      return; // sem registo não se tenta, para não voltar a abrir ao recarregar
    }
    window.open(url, "_blank", "noopener");
  }, [url, token]);

  return (
    <section className={styles.box}>
      <h1>Pedido {number} registado.</h1>
      <Text size="lg">Falta só enviar a mensagem.</Text>
      <pre className={styles.message}>{message}</pre>
      {url && <Button href={url} {...{ target: "_blank", rel: "noreferrer" }} variant="fill" color="primary" size="lg" icon="send" block>Enviar no WhatsApp</Button>}
      <div className={styles.actions}>
        <CopyButton value={message} copiedLabel="Mensagem copiada">Copiar mensagem</CopyButton>
        {whatsapp && <CopyButton variant="ghost" value={whatsapp} copiedLabel="Número copiado" aria-label={`Copiar o número ${whatsapp}`}>{whatsapp}</CopyButton>}
      </div>
    </section>
  );
}
