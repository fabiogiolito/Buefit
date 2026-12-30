import { Button, EmptyState } from "uizg";

export default function NotFound() {
  return <EmptyState icon="calendarDays" title="Esta data não existe" actions={<Button href="/admin/agenda">Ver a semana</Button>} />;
}
