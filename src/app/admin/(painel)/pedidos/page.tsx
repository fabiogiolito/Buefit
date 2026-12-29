import type { Metadata } from "next";
import { EmptyState, Text } from "uizg";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Pedidos" };

export default async function Page() {
  await requireUser();
  return (
    <>
      <Text size="title" as="h1">Pedidos</Text>
      <EmptyState title="Por construir" description="Lista de pedidos, estados, pagamento e conversa no WhatsApp." />
    </>
  );
}
