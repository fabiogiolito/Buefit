import type { Metadata } from "next";
import { EmptyState, Text } from "uizg";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Catálogo" };

export default async function Page() {
  await requireUser();
  return (
    <>
      <Text size="title" as="h1">Catálogo</Text>
      <EmptyState title="Por construir" description="Ingredientes, pokes, produtos, dietas e alergéneos." />
    </>
  );
}
