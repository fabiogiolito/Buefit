import type { Metadata } from "next";
import { Button } from "uizg";
import { PageMessage } from "./page-message";

export const metadata: Metadata = { title: "Página não encontrada · Bué FIT!" };

export default function NotFound() {
  return (
    <PageMessage title="Não encontrámos esta página" text="Confirma se o link foi copiado por completo. Se precisares de ajuda, fala connosco."
      actions={<><Button href="/encomendar" variant="fill" color="primary">Encomendar</Button><Button href="/">Página inicial</Button></>} />
  );
}
