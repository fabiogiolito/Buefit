"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Banner, Button, Card, EmptyState, Field, Input, Modal, Select, Text } from "uizg";
import { dishKey } from "@/lib/menu";
import css from "../components/admin.module.css";
import { run } from "../components/save";
import { createMenu } from "./actions";

type Menu = { id: number; key: string; label: string; live: boolean; status: "rascunho" | "publicado"; dishes: number; names: string[] };
type Choice = { key: string; label: string; taken: boolean };

const count = (n: number) => (n === 1 ? "1 prato" : `${n} pratos`);

export function MenuList({ menus, choices, proposed }: { menus: Menu[]; choices: Choice[]; proposed: string }) {
  const [creating, setCreating] = useState<{ copyFrom: number | null } | null>(null);
  const [query, setQuery] = useState("");
  const live = menus.find((m) => m.live);
  const needle = dishKey(query);
  const found = menus.map((m) => ({ ...m, matches: needle ? m.names.filter((n) => dishKey(n).includes(needle)) : [] })).filter((m) => !needle || m.matches.length);
  const drafts = found.filter((m) => m.status === "rascunho");
  const published = found.filter((m) => m.status === "publicado");

  const row = (m: (typeof found)[number]) => (
    <li key={m.id} className={css.item}>
      <div className={css.itemText}>
        <Link href={`/admin/menu/${m.key}`} className={css.itemName} style={{ textDecoration: "underline" }}>{m.label}</Link>
        <Text size="sm" tone="muted">{m.matches.length ? m.matches.join(" · ") : count(m.dishes)}</Text>
      </div>
      <Badge color={m.live ? "success" : m.status === "rascunho" ? "warning" : "default"} variant="flat">{m.live ? "No site" : m.status === "rascunho" ? "Rascunho" : "Publicado"}</Badge>
      <Button size="sm" variant="ghost" icon="copy" aria-label={`Duplicar ${m.label}`} title="Duplicar para outra semana" onClick={() => setCreating({ copyFrom: m.id })} />
    </li>
  );
  const list = (title: string, rows: typeof found) => rows.length > 0 && (
    <section className={css.tight} aria-label={title}>
      <Text size="lg" as="h2" weight="medium">{title}</Text>
      <ul className={css.tight} style={{ listStyle: "none", margin: 0, padding: 0 }}>{rows.map(row)}</ul>
    </section>
  );

  return (
    <div className={css.page}>
      <div className={css.header}>
        <Text size="title" as="h1">Menu da semana</Text>
        <Button variant="fill" color="primary" icon="plus" onClick={() => setCreating({ copyFrom: null })}>Criar menu</Button>
      </div>
      {live
        ? <Card title={live.label} description={`Está no site agora, com ${count(live.dishes)}.`} trailing={<Button href={`/admin/menu/${live.key}`}>Abrir</Button>} />
        : <Banner color="warning" title="O site está sem menu" description="Cria um menu e publica-o." />}
      <Field label="Procurar um prato"><Input icon="search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ex.: baião" /></Field>
      {list("Rascunhos", drafts)}
      {list("Histórico", published)}
      {!found.length && <EmptyState title="Nada encontrado" description={query ? `Nenhuma semana tem “${query}”.` : "Ainda não há menus."} />}
      {creating && <CreateDialog menus={menus} choices={choices} proposed={proposed} initialCopy={creating.copyFrom} onClose={() => setCreating(null)} />}
    </div>
  );
}

function CreateDialog({ menus, choices, proposed, initialCopy, onClose }: { menus: Menu[]; choices: Choice[]; proposed: string; initialCopy: number | null; onClose: () => void }) {
  const router = useRouter();
  const [week, setWeek] = useState(proposed);
  const [copy, setCopy] = useState(String(initialCopy ?? ""));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const create = async () => {
    setSaving(true);
    const result = await run(() => createMenu(week, copy ? Number(copy) : null));
    if (result.ok) {
      // Fechar primeiro: o Next guarda esta página escondida e uma janela aberta bloquearia a seguinte.
      onClose();
      return router.push(`/admin/menu/${week}`);
    }
    setSaving(false);
    setError(result.error);
  };
  return (
    <Modal open onClose={onClose} hideClose title="Criar menu" description="Fica em rascunho até o publicares." footer={
      <>
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button variant="fill" color="primary" disabled={saving} aria-busy={saving} onClick={create}>{saving ? "A criar…" : "Criar rascunho"}</Button>
      </>
    }>
      <div className={css.stack}>
        {error && <Banner color="danger" title={error} />}
        <Field label="Semana">
          <Select value={week} onChange={(e) => setWeek(e.target.value)} block>
            {choices.map((c) => <option key={c.key} value={c.key} disabled={c.taken}>{c.label}{c.taken ? " (já tem menu)" : ""}</option>)}
          </Select>
        </Field>
        <Field label="Começar" hint="A cópia traz pratos, sopas, sumos, preços extra e dietas.">
          <Select value={copy} onChange={(e) => setCopy(e.target.value)} block>
            <option value="">Em branco</option>
            {menus.map((m) => <option key={m.id} value={m.id}>Cópia da {m.label.replace("Semana", "semana")}</option>)}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}
