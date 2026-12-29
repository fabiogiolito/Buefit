import type { Metadata } from "next";
import { EmptyState, Text } from "uizg";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Loja" };

export default async function Page() {
  await requireUser();
  return (
    <>
      <Text size="title" as="h1">Loja</Text>
      <EmptyState title="Por construir" description="Zonas e taxas, dias de entrega, pokes, pagamentos e mensagens." />
    </>
  );
}
