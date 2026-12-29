import type { Metadata } from "next";
import { EmptyState, Text } from "uizg";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Clientes" };

export default async function Page() {
  await requireUser();
  return (
    <>
      <Text size="title" as="h1">Clientes</Text>
      <EmptyState title="Por construir" description="Histórico e notas de cada cliente." />
    </>
  );
}
