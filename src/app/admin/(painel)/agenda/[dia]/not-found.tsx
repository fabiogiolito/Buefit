import { Button, EmptyState } from "uizg";

export default function NotFound() {
  return <EmptyState title="Esta data não existe" actions={<Button href="/admin/agenda">Ver a semana</Button>} />;
}
