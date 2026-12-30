"use client";

import { Button } from "uizg";
import { PageMessage } from "./page-message";

/* A encomenda está no localStorage: um erro na página não a perde. */
export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <PageMessage title="Não conseguimos abrir esta página" text="Tenta outra vez daqui a pouco. Se estavas a encomendar, a tua encomenda continua guardada."
      actions={<><Button onClick={() => retry()} variant="fill" color="primary">Tentar outra vez</Button><Button href="/">Página inicial</Button></>} />
  );
}
