"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Banner, Button, Card, EmptyState, Field, Input, Modal, Select, Text } from "uizg";
import { formatMoment } from "@/lib/dates";
import type { DeliveryPlan } from "@/lib/delivery";
import { dishKey, type MenuDates, type MenuState } from "@/lib/menu";
import css from "../components/admin.module.css";
import { run, useErrorFocus } from "../components/save";
import { PeriodFields } from "./period-fields";
import { createMenu } from "./actions";
import { StateBadge } from "./state-badge";

type Menu = { id: number; key: string; label: string; state: MenuState; text: string; startsOn: string; ordersFrom: Date; ordersUntil: Date | null; dishes: number; names: string[] };
type Choice = { key: string; label: string; dates: MenuDates; taken: boolean };

const count = (n: number) => (n === 1 ? "1 prato" : `${n} pratos`);

type Gap = { text: string; started: boolean };

export function MenuList({ menus, choices, proposed, today, plan, gaps }: { menus: Menu[]; choices: Choice[]; proposed: string; today: string; plan: DeliveryPlan; gaps: Gap[] }) {
  const [creating, setCreating] = useState<{ copyFrom: number | null } | null>(null);
  const [query, setQuery] = useState("");
  const live = menus.find((m) => m.state === "no-site");
  const next = menus.filter((m) => m.state === "agendado").sort((a, b) => Number(a.ordersFrom) - Number(b.ordersFrom))[0];
  const needle = dishKey(query);
  const found = menus.map((m) => ({ ...m, matches: needle ? m.names.filter((n) => dishKey(n).includes(needle)) : [] })).filter((m) => !needle || m.matches.length);
  const inState = (...states: MenuState[]) => found.filter((m) => states.includes(m.state));

  const row = (m: (typeof found)[number]) => (
    <li key={m.id} className={css.item}>
      <div className={css.itemText}>
        <Link href={`/admin/menu/${m.key}`} className={css.itemName} style={{ textDecoration: "underline" }}>{m.label}</Link>
        <Text size="sm" tone="muted">{m.matches.length ? m.matches.join(" · ") : `${count(m.dishes)}${m.state === "agendado" || m.state === "em-entrega" ? ` · ${m.text}` : ""}`}</Text>
      </div>
      <StateBadge state={m.state} />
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
        ? <Card title={live.label} description={`${live.text} Tem ${count(live.dishes)}.`} trailing={<Button href={`/admin/menu/${live.key}`}>Abrir</Button>} />
        : <Banner color="warning" title="O site está sem menu" description={next ? `O próximo, ${next.label}, aceita encomendas a partir de ${formatMoment(next.ordersFrom)}.` : "Cria um menu e publica-o."} />}
      {live && !next && (
        <Banner color="warning" title="Falta o menu seguinte" description={live.ordersUntil ? `Não há nenhum menu publicado a seguir a este. Depois de ${formatMoment(live.ordersUntil)}, ninguém consegue encomendar pratos da semana.` : "Não há nenhum menu publicado a seguir a este e ninguém consegue encomendar pratos da semana."} />
      )}
      {/* Sem menu no site, a espera que já começou é a do aviso de cima. */}
      {gaps.filter((gap) => live || !gap.started).map((gap) => <Banner key={gap.text} color="warning" title="Há um período sem encomendas" description={gap.text} />)}
      <Field label="Procurar um prato"><Input icon="search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ex.: baião" /></Field>
      {list("Rascunhos", inState("rascunho"))}
      {list("Publicados", inState("agendado", "no-site", "em-entrega"))}
      {list("Terminados", inState("terminado"))}
      {!found.length && <EmptyState title="Nada encontrado" description={query ? `Nenhuma semana tem “${query}”.` : "Ainda não há menus."} />}
      {creating && <CreateDialog menus={menus} choices={choices} proposed={proposed} today={today} plan={plan} initialCopy={creating.copyFrom} onClose={() => setCreating(null)} />}
    </div>
  );
}

function CreateDialog({ menus, choices, proposed, today, plan, initialCopy, onClose }: { menus: Menu[]; choices: Choice[]; proposed: string; today: string; plan: DeliveryPlan; initialCopy: number | null; onClose: () => void }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const datesOf = (key: string) => choices.find((c) => c.key === key)!.dates;
  const [week, setWeek] = useState(proposed);
  const [dates, setDates] = useState(datesOf(proposed));
  const form = useErrorFocus<HTMLDivElement>(fields);
  const [copy, setCopy] = useState(String(initialCopy ?? ""));
  const [saving, setSaving] = useState(false);
  const create = async () => {
    setSaving(true);
    const result = await run(() => createMenu(week, copy ? Number(copy) : null, dates));
    if (result.ok) {
      // Fechar primeiro: o Next guarda esta página escondida e uma janela aberta bloquearia a seguinte.
      onClose();
      return router.push(`/admin/menu/${week}`);
    }
    setSaving(false);
    setError(result.error);
    setFields(result.fields ?? {});
  };
  return (
    <Modal open onClose={onClose} hideClose title="Criar menu" description="Fica em rascunho até o publicares." footer={
      <>
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button variant="fill" color="primary" disabled={saving} aria-busy={saving} onClick={create}>{saving ? "A criar…" : "Criar rascunho"}</Button>
      </>
    }>
      <div ref={form} className={css.stack}>
        {error && !Object.keys(fields).length && <Banner color="danger" title={error} />}
        <Field label="Semana">
          <Select value={week} onChange={(e) => { setWeek(e.target.value); setDates(datesOf(e.target.value)); }} block>
            {choices.map((c) => <option key={c.key} value={c.key} disabled={c.taken}>{c.label}{c.taken ? " (já tem menu)" : ""}</option>)}
          </Select>
        </Field>
        <PeriodFields value={dates} errors={fields} plan={plan} onChange={setDates} />
        {dates.endsOn && dates.endsOn < today && <Text size="sm" style={{ color: "var(--color-warning)" }}>Estas datas já passaram: o menu não vai aparecer no site.</Text>}
        <Field label="Conteúdo" hint="A cópia traz pratos, sopas, sumos, preços extra e dietas.">
          <Select value={copy} onChange={(e) => setCopy(e.target.value)} block>
            <option value="">Em branco</option>
            {menus.map((m) => <option key={m.id} value={m.id}>Cópia da {m.label.replace("Semana", "semana")}</option>)}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}
