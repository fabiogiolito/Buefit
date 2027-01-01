import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, Text } from "uizg";
import css from "./admin.module.css";

/* O topo de todas as páginas: voltar, título com as etiquetas ao lado e as ações à direita, com a principal em último. */
export const PageHeader = ({ title, back, badges, note, children }: { title: string; back?: { href: string; label: string }; badges?: ReactNode; note?: ReactNode; children?: ReactNode }) => (
  <header className={css.pageHeader}>
    {back && <Link href={back.href} className={css.back}><Icon name="chevronLeft" />{back.label}</Link>}
    <div className={css.header}>
      <div className={css.titleRow}><Text size="title" as="h1" className={css.wrap}>{title}</Text>{badges}</div>
      {children && <div className={css.row}>{children}</div>}
    </div>
    {note && <Text tone="muted">{note}</Text>}
  </header>
);

/* Título de um grupo, com a ação que lhe pertence à direita. */
export const SectionHeader = ({ title, count, note, children }: { title: string; count?: number; note?: ReactNode; children?: ReactNode }) => (
  <div className={css.tight}>
    <div className={css.header}>
      <Text as="h2" size="lg" weight="medium">{title}{count !== undefined && <span className={css.count}> {count}</span>}</Text>
      {children && <div className={css.row}>{children}</div>}
    </div>
    {note && <Text size="sm" tone="muted">{note}</Text>}
  </div>
);
