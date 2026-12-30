import Link from "next/link";
import type { ReactNode } from "react";
import { Text } from "uizg";

/* Página inteira com a marca e uma mensagem: 404 e erros. */
export function PageMessage({ title, text, actions }: { title: string; text: string; actions: ReactNode }) {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", alignContent: "center", justifyItems: "center", gap: "var(--space-4)", padding: "var(--space-4)", textAlign: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <Link href="/"><img src="/images/wordmark.svg" alt="Bué FIT!, página inicial" width={160} style={{ height: "auto" }} /></Link>
      <Text size="display" as="h1">{title}</Text>
      <Text tone="muted">{text}</Text>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "var(--inline-gap)" }}>{actions}</div>
    </main>
  );
}
