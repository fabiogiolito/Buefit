import type { Metadata } from "next";
import { EmptyState, Text } from "uizg";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Estatísticas" };

export default async function Page() {
  await requireUser();
  return (
    <>
      <Text size="title" as="h1">Estatísticas</Text>
      <EmptyState title="Por construir" description="Itens mais pedidos, receita, volume, zonas e exportação." />
    </>
  );
}
