import type { Metadata } from "next";
import { EmptyState, Text } from "uizg";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Cozinha" };

export default async function Page() {
  await requireUser();
  return (
    <>
      <Text size="title" as="h1">Cozinha</Text>
      <EmptyState title="Por construir" description="Totais por prato para cada dia de entrega." />
    </>
  );
}
