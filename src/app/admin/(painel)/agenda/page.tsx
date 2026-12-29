import type { Metadata } from "next";
import { EmptyState, Text } from "uizg";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Agenda" };

export default async function Page() {
  await requireUser();
  return (
    <>
      <Text size="title" as="h1">Agenda</Text>
      <EmptyState title="Por construir" description="Semana de entregas, rotas por zona e lembretes." />
    </>
  );
}
