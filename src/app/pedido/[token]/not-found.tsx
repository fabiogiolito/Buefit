import { Button, Text } from "uizg";
import styles from "@/app/encomendar/encomendar.module.css";

export default function NotFound() {
  return (
    <main className={styles.empty}>
      <Text size="display" as="h1">Não encontrámos este pedido</Text>
      <Text tone="muted">Confirma se o link foi copiado por completo. Se precisares de ajuda, fala connosco.</Text>
      <Button href="/encomendar" variant="fill" color="primary">Fazer uma encomenda</Button>
    </main>
  );
}
