import { Button, EmptyState } from "uizg";

export default function NotFound() {
  return <EmptyState icon="clipboardList" title="Este pedido não existe" actions={<Button href="/admin/pedidos">Ver todos os pedidos</Button>} />;
}
