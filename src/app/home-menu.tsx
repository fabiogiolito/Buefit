"use client";

import { Popover } from "uizg";

/* As âncoras do topo, no telemóvel. */
export function HomeMenu({ links }: { links: { href: string; label: string }[] }) {
  return (
    <Popover
      label="Menu" align="end" variant="ghost" panelLabel="Secções da página"
      content={(close) => (
        <nav aria-label="Secções" style={{ display: "grid" }}>
          {links.map((link) => (
            <a key={link.href} href={link.href} onClick={close} style={{ padding: "var(--space-3)", color: "inherit", textDecoration: "none", fontWeight: "var(--font-weight-bold)" }}>
              {link.label}
            </a>
          ))}
        </nav>
      )}
    />
  );
}
