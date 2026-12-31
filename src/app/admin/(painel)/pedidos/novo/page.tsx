import type { Metadata } from "next";
import { Text } from "uizg";
import { db } from "@/db";
import { randomOrderToken } from "@/db/codes";
import { freeReference } from "@/db/orders";
import { requireUser } from "@/server/auth";
import { formOptions } from "../options";
import { OrderForm } from "../order-form";
import styles from "../pedidos.module.css";

export const metadata: Metadata = { title: "Novo pedido" };

export default async function Page() {
  await requireUser();
  const options = await formOptions();
  /* Já é o token do pedido: se o formulário for enviado duas vezes, a segunda devolve o mesmo pedido. */
  const token = randomOrderToken(await freeReference(db));
  return (
    <div className={styles.page}>
      <Text size="title" as="h1">Novo pedido</Text>
      <OrderForm key={token} order={null} token={token} options={options} />
    </div>
  );
}
