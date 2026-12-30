"use client";

import Link from "next/link";
import { Fragment, useRef, useState } from "react";
import { Badge, Button, confirm, EmptyState, Field, Input, NumberInput, Switch, Text, toast } from "uizg";
import { formatEuro } from "@/lib/format";
import { tierInfo, type Tier } from "@/lib/tiers";
import type { ItemState } from "../components/actions";
import css from "../components/admin.module.css";
import { ItemListWithArchive } from "../components/item-list";
import { PriceInput } from "../components/price-input";
import { EditDrawer, run, SaveBar, toastError, toastUndo, useDraft, useErrorFocus } from "../components/save";
import { savePriceTables, saveSize } from "./actions";

type Size = { id: number; code: string; weightGrams: number | null; state: ItemState };
type Row = { key: string; quantity: number | null; priceCents: number | null; active: boolean };
type PriceTable = { key: string; categoryId: number; sizeId: number | null; title: string; hidden: boolean; version: string; tiers: Tier[] };
type DraftTable = { key: string; version: string; rows: Row[] };

let created = 0;
const sortRows = (rows: Row[]) => [...rows].sort((a, b) => (a.quantity ?? Infinity) - (b.quantity ?? Infinity));
const toDraft = (table: PriceTable): DraftTable => ({
  key: table.key, version: table.version,
  rows: table.tiers.some((t) => t.quantity === 1)
    ? table.tiers.map((t) => ({ key: String(t.quantity), ...t }))
    : [{ key: "1", quantity: 1, priceCents: null, active: true }, ...table.tiers.map((t) => ({ key: String(t.quantity), ...t }))],
});

/* Avisos e valores calculados; só entram as linhas já completas. */
function compute(rows: Row[]) {
  const complete = rows.filter((r): r is Row & { quantity: number; priceCents: number } => r.quantity !== null && r.priceCents !== null);
  const info = tierInfo(complete);
  return new Map(complete.map((r, i) => [r.key, info[i]]));
}

export function PriceEditor({ tables, sizes, pokeCents }: { tables: PriceTable[]; sizes: Size[]; pokeCents: number | null }) {
  const { draft, base, dirty, setDraft, discard, saved } = useDraft(tables.map(toDraft), tables.map((t) => `${t.key}=${t.version}`).join());
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({}); // '<tabela>/<linha>.<campo>'
  const [editing, setEditing] = useState<{ id: number | null } | null>(null);
  const root = useErrorFocus<HTMLFieldSetElement>(errors);
  const newSize = useRef<HTMLButtonElement>(null);
  const setRows = (key: string, change: (rows: Row[]) => Row[]) => setDraft((all) => all.map((t) => (t.key === key ? { ...t, rows: change(t.rows) } : t)));
  const title = (key: string) => tables.find((t) => t.key === key)?.title ?? "";

  const save = async () => {
    const changed = draft.filter((t, i) => JSON.stringify(t) !== JSON.stringify(base[i])).map((t) => ({ ...t, rows: sortRows(t.rows) }));
    const warnings = changed.flatMap((t) => [...compute(t.rows).values()].flatMap((r) => (r.warning ? [`${title(t.key)}: ${r.warning}`] : [])));
    if (warnings.length && !(await confirm({ title: "Gravar com pacotes mais caros?", description: warnings.join(" "), confirmLabel: "Gravar assim", cancelLabel: "Rever" }))) return;
    setSaving(true);
    const result = await run(() => savePriceTables(changed.map((t) => {
      const { categoryId, sizeId } = tables.find((x) => x.key === t.key)!;
      return { categoryId, sizeId, version: t.version, tiers: t.rows.map((r) => ({ quantity: r.quantity ?? 0, priceCents: r.priceCents, active: r.active })) };
    })));
    setSaving(false);
    if (!result.ok) {
      setErrors(Object.fromEntries(Object.entries(result.fields ?? {}).map(([path, message]) => {
        const [table, row, field] = path.split(".");
        return [`${changed[Number(table)].key}/${changed[Number(table)].rows[Number(row)].key}.${field}`, message];
      })));
      return toastError(result.error);
    }
    setErrors({});
    saved();
    const names = changed.map((t) => title(t.key));
    const allHidden = changed.every((t) => tables.find((x) => x.key === t.key)?.hidden);
    toast(`Preços ${names.length === 1 ? `de ${names[0]}` : `de ${names.length} tabelas`} gravados.${allHidden ? "" : " Já estão no site."}`);
  };

  const size = sizes.find((s) => s.id === editing?.id);
  return (
    <div className={css.page}>
      <Text size="title" as="h1">Preços e pacotes</Text>
      <section className={css.stack} aria-label="Tamanhos">
        <div className={css.header}><Text as="h2" size="lg" weight="medium">Tamanhos das marmitas</Text><Button size="sm" icon="plus" ref={newSize} onClick={() => setEditing({ id: null })}>Novo tamanho</Button></div>
        <ItemListWithArchive list="mealSizes" label="Tamanhos"
          empty={<EmptyState size="sm" icon="scale" title="Sem tamanhos" description="Cada marmita vende-se num tamanho, com os seus preços e pacotes."
            actions={<Button icon="plus" onClick={() => { newSize.current?.focus(); setEditing({ id: null }); }}>Novo tamanho</Button>} />}
          restoreTo="escondido" onEdit={(id) => setEditing({ id: Number(id) })}
          items={sizes.map((s) => ({ id: String(s.id), name: s.code, state: s.state, detail: <Text size="sm" tone="muted">{s.weightGrams ? `${s.weightGrams} g` : "Sem peso"}</Text> }))} />
      </section>

      <fieldset ref={root} disabled={saving} className={`${css.fields} ${css.page}`}>
        {draft.map((table) => {
          const source = tables.find((t) => t.key === table.key);
          return source && <TierTable key={table.key} table={table} title={source.title} hidden={source.hidden} errors={errors} setRows={(change) => setRows(table.key, change)} />;
        })}
      </fieldset>

      <section className={css.tight} aria-label="Pokes">
        <Text as="h2" size="lg" weight="medium">Pokes</Text>
        <Text>Preço base: {pokeCents === null ? "por definir" : formatEuro(pokeCents)}. Os pokes não têm pacotes. <Link href="/admin/loja#pokes">Mudar em Loja</Link></Text>
      </section>
      <SaveBar dirty={dirty} saving={saving} onSave={save} onDiscard={() => { discard(); setErrors({}); }} />
      {editing && <SizeDrawer size={size} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TierTable({ table, title, hidden, errors, setRows }: { table: DraftTable; title: string; hidden: boolean; errors: Record<string, string>; setRows: (change: (rows: Row[]) => Row[]) => void }) {
  const info = compute(table.rows);
  const set = (key: string, patch: Partial<Row>) => setRows((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = async (row: Row) => {
    const name = row.quantity === null ? "esta linha" : `o pacote de ${row.quantity}`;
    if ((row.quantity !== null || row.priceCents !== null) && !(await confirm({ title: `Tirar ${name}?`, description: "Sai da tabela quando gravares. Para o usar mais tarde, desliga-o em vez de o tirar.", confirmLabel: "Tirar", cancelLabel: "Cancelar" }))) return;
    setRows((rows) => rows.filter((r) => r.key !== row.key));
    if (row.quantity !== null) toastUndo(`${title}: pacote de ${row.quantity} tirado. Falta gravar.`, () => setRows((rows) => sortRows([...rows.filter((r) => r.key !== row.key), row])));
  };
  return (
    <section className={css.tight} aria-label={title}>
      <div className={css.row}><Text as="h2" size="lg" weight="medium">{title}</Text>{hidden && <Badge variant="flat">Escondido do site</Badge>}</div>
      <table className={css.table}>
        <thead><tr><th scope="col">Quantidade</th><th scope="col">Preço total</th><th scope="col">Por unidade</th><th scope="col">Poupança</th><th scope="col">Ativo</th><th scope="col"><span className="visually-hidden">Tirar</span></th></tr></thead>
        <tbody>
          {table.rows.map((row) => {
            const single = row.key === "1";
            const values = info.get(row.key);
            const name = row.quantity === null ? "pacote novo" : single ? "1 unidade" : `pacote de ${row.quantity}`;
            const [quantity, price] = [errors[`${table.key}/${row.key}.quantity`], errors[`${table.key}/${row.key}.price`]];
            return (
              <Fragment key={row.key}>
                <tr>
                  <td data-label="Quantidade" className={css.short}>
                    {single ? <span className={css.number}>1</span> : (
                      <Field error={!!quantity} hint={quantity}>
                        <NumberInput hideStepper aria-label={`${title}, quantidade do ${name}`} min={2} max={1000} value={row.quantity}
                          onValueChange={(value) => setRows((rows) => sortRows(rows.map((r) => (r.key === row.key ? { ...r, quantity: value } : r))))} />
                      </Field>
                    )}
                  </td>
                  <td data-label="Preço total" className={css.short}>
                    <Field error={!!price} hint={price}><PriceInput aria-label={`${title}, preço de ${name}`} value={row.priceCents} onChange={(priceCents) => set(row.key, { priceCents })} /></Field>
                  </td>
                  <td data-label="Por unidade" className={css.number}>{values ? formatEuro(values.unitCents) : "–"}</td>
                  <td data-label="Poupança" className={css.number}>{!values || single ? "–" : values.savingCents > 0 ? `${formatEuro(values.savingCents)} (${values.savingPercent}%)` : "sem poupança"}</td>
                  <td data-label="Ativo">{single ? "sempre" : <Switch size="sm" aria-label={`${title}, ${name} ativo`} checked={row.active} onChange={(e) => set(row.key, { active: e.target.checked })} />}</td>
                  <td>{!single && <Button size="sm" variant="ghost" icon="x" aria-label={`${title}, tirar ${name}`} onClick={() => remove(row)}>Tirar</Button>}</td>
                </tr>
                {values?.warning && <tr className={css.noteRow}><td colSpan={6} className={css.note} role="status">{values.warning}</td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      <div><Button size="sm" icon="plus" onClick={() => setRows((rows) => [...rows, { key: `novo-${++created}`, quantity: null, priceCents: null, active: true }])}>Juntar pacote<span className="visually-hidden"> a {title}</span></Button></div>
    </section>
  );
}

function SizeDrawer({ size, onClose }: { size?: Size; onClose: () => void }) {
  const initial = { code: size?.code ?? "", weightGrams: size?.weightGrams ?? null };
  const [value, setValue] = useState(initial);
  return (
    <EditDrawer title={size ? `Editar tamanho ${size.code}` : "Novo tamanho"} dirty={JSON.stringify(value) !== JSON.stringify(initial)} onClose={onClose}
      onSave={async () => {
        const result = await saveSize({ id: size?.id ?? null, ...value });
        if (result.ok) toast(size ? `Tamanho ${value.code} gravado.` : `Tamanho ${value.code} criado e escondido. Grava os preços por unidade e ativa-o.`);
        return result;
      }}>
      {(errors) => (
        <>
          <Field label="Nome" error={!!errors.name} hint={errors.name ?? "O que o cliente vê, por exemplo XL."}><Input value={value.code} maxLength={20} onChange={(e) => setValue({ ...value, code: e.target.value })} /></Field>
          <Field label="Peso em gramas" error={!!errors.weight} hint={errors.weight}><NumberInput hideStepper unit="g" min={1} max={10000} value={value.weightGrams} onValueChange={(weightGrams) => setValue({ ...value, weightGrams })} /></Field>
          {!size && <Text size="sm" tone="muted">Começa escondido. Só se pode ativar com preço por unidade no Menu da semana e no Personalizado.</Text>}
        </>
      )}
    </EditDrawer>
  );
}
