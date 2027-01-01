"use client";

import { usePathname } from "next/navigation";
import { AppShell, Button, Confirmer, List, ListItem, ListSection, SideNav, Text, Toaster, type IconName } from "uizg";
import { logout } from "../actions";
import css from "./components/admin.module.css";
import { NewVersion } from "./new-version";
import { Approver } from "./pedidos/approval";

const sections: { title: string; items: { slug: string; label: string; icon: IconName }[] }[] = [
  { title: "Operação", items: [
    { slug: "pedidos", label: "Pedidos", icon: "clipboardList" },
    { slug: "cozinha", label: "Cozinha", icon: "chefHat" },
    { slug: "agenda", label: "Agenda", icon: "calendarDays" },
    { slug: "clientes", label: "Clientes", icon: "users" },
    { slug: "estatisticas", label: "Estatísticas", icon: "chartColumn" },
  ] },
  { title: "Conteúdo", items: [
    { slug: "menu", label: "Menu da semana", icon: "utensils" },
    { slug: "catalogo", label: "Catálogo", icon: "salad" },
    { slug: "precos", label: "Preços e pacotes", icon: "tag" },
  ] },
  { title: "Definições", items: [
    { slug: "loja", label: "Loja", icon: "store" },
    { slug: "site", label: "Site", icon: "globe" },
    { slug: "equipa", label: "Equipa", icon: "userCog" },
  ] },
];

export function AdminShell({ user, version, children }: { user: { name: string; email: string }; version: string; children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div style={{ height: "100dvh" }}>
      <AppShell
        className={css.shell}
        // eslint-disable-next-line @next/next/no-img-element
        header={<img src="/images/wordmark.png" alt="" style={{ height: 28 }} />}
        nav={
          <SideNav
            aria-label="Admin"
            // eslint-disable-next-line @next/next/no-img-element
            header={<img src="/images/wordmark.png" alt="Bué FIT!" style={{ height: 32, alignSelf: "flex-start" }} />}
            footer={
              <form action={logout} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--inline-gap)" }}>
                <Text size="sm" tone="muted" title={user.email} style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{user.name}</Text>
                <Button type="submit" variant="ghost" size="sm" icon="logOut">Sair</Button>
              </form>
            }
          >
            <List>
              {sections.map((section) => (
                <ListSection key={section.title} title={section.title}>
                  {section.items.map(({ slug, label, icon }) => (
                    <ListItem key={slug} href={`/admin/${slug}`} label={label} icon={icon} selected={pathname === `/admin/${slug}` || pathname.startsWith(`/admin/${slug}/`)} />
                  ))}
                </ListSection>
              ))}
            </List>
          </SideNav>
        }
      >
        {/* A largura de todas as páginas do admin: só se define aqui. */}
        <div style={{ maxWidth: 1200, marginInline: "auto" }}>
          <NewVersion version={version} />
          {children}
        </div>
      </AppShell>
      <Toaster />
      <Confirmer />
      <Approver />
    </div>
  );
}
