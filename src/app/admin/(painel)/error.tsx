"use client";

import { Button, EmptyState } from "uizg";

/* A moldura do admin continua à volta, com a navegação. */
export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <div role="alert">
      <EmptyState icon="triangleAlert" title="Não foi possível abrir esta página" description="Tenta outra vez. Se continuar, recarrega a página ou volta aos pedidos."
        actions={<><Button onClick={() => retry()} variant="fill" color="primary">Tentar outra vez</Button><Button href="/admin/pedidos">Ver os pedidos</Button></>} />
    </div>
  );
}
