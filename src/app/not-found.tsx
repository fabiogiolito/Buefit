import type { Metadata } from "next";
import { Button } from "uizg";
import { PageMessage } from "./page-message";

export const metadata: Metadata = { title: "Página não encontrada · Bué FIT!" };

export default function NotFound() {
  return (
    <PageMessage title="Não encontrámos esta página" text="O endereço pode estar incompleto ou a página já não existe."
      actions={<><Button href="/encomendar" variant="fill" color="primary">Encomendar</Button><Button href="/">Página inicial</Button></>} />
  );
}
