"use client";

import "./globals.css";
import { Button } from "uizg";
import { PageMessage } from "./page-message";

/* Só quando falha o layout raiz. Substitui-o, por isso traz o <html> e fica com as fontes do sistema. */
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="pt-PT" data-theme="light" data-touch="auto">
      <body>
        <title>Bué FIT!</title>
        <PageMessage title="Não conseguimos abrir o site" text="Tenta outra vez daqui a pouco." actions={<Button onClick={() => retry()} variant="fill" color="primary">Tentar outra vez</Button>} />
      </body>
    </html>
  );
}
