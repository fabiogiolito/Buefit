import { Button, EmptyState } from "uizg";

export default function NotFound() {
  return <EmptyState title="Este cliente não existe" description="Pode ter sido apagado." actions={<Button href="/admin/clientes">Ver todos os clientes</Button>} />;
}
