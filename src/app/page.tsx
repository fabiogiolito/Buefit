import { Text } from "uizg";
import { getActiveMenu, getCatalog } from "@/server/catalog";

/* Provisória: a homepage é uma das etapas seguintes. Mostra o menu ativo para se ver a publicação imediata. */
export default async function Page() {
  const [menu, { categories }] = await Promise.all([getActiveMenu(), getCatalog()]);
  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "var(--space-8) var(--space-4)", display: "grid", gap: "var(--space-6)" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/wordmark.png" alt="Bué FIT!" height={48} />
      <Text size="display" as="h1">Site em construção</Text>
      {menu && categories.filter((c) => c.weekly && menu.items.some((i) => i.categoryId === c.id)).map((c) => (
        <section key={c.id}>
          <Text size="title">{c.name}</Text>
          <ol style={{ lineHeight: "var(--line-height-relaxed)", paddingInlineStart: "var(--space-6)" }}>
            {menu.items.filter((i) => i.categoryId === c.id).map((i) => <li key={i.id}>{i.name}</li>)}
          </ol>
        </section>
      ))}
    </main>
  );
}
