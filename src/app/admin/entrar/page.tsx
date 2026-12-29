import type { Metadata } from "next";
import { Card, Text } from "uizg";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

export default function Page() {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", alignContent: "center", justifyItems: "center", gap: "var(--space-6)", padding: "var(--space-4)" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/wordmark.png" alt="Bué FIT!" height={48} />
      <Card size="lg" style={{ width: "min(100%, 400px)" }}>
        <Text size="title" as="h1">Entrar no admin</Text>
        <LoginForm />
      </Card>
    </main>
  );
}
