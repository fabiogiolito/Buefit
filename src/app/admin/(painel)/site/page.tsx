import type { Metadata } from "next";
import { EmptyState, Text } from "uizg";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Site" };

export default async function Page() {
  await requireUser();
  return (
    <>
      <Text size="title" as="h1">Site</Text>
      <EmptyState title="Por construir" description="Textos da página inicial, SEO, galeria e Instagram." />
    </>
  );
}
