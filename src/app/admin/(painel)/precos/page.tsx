import type { Metadata } from "next";
import { EmptyState, Text } from "uizg";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Preços e pacotes" };

export default async function Page() {
  await requireUser();
  return (
    <>
      <Text size="title" as="h1">Preços e pacotes</Text>
      <EmptyState title="Por construir" description="Preços por tamanho e patamares de desconto." />
    </>
  );
}
