"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Badge, Button, confirm, EmptyState, Field, Input, NumberInput, Switch, Text, toast } from "uizg";
import { formatEuro } from "@/lib/format";
import { tierInfo, type Tier } from "@/lib/tiers";
import type { ItemState } from "../components/actions";
import css from "../components/admin.module.css";
import { ItemListWithArchive } from "../components/item-list";
import { PriceInput } from "../components/price-input";
import { EditDrawer, run, toastError, toastUndo, useDraft, useErrorFocus, useLeaveGuard } from "../components/save";
import { savePriceTables, saveSize } from "./actions";

type Size = { id: number; code: string; weightGrams: number | null; state: ItemState };
type Category = { id: number; name: string };
type Row = { key: string; quantity: number | null; priceCents: number | null; active: boolean };
type PriceTable = { key: string; categoryId: number; sizeId: number | null; title: string; hidden: boolean; version: string; tiers: Tier[] };

let created = 0;
const sortRows = (rows: Row[]) => [...rows].sort((a, b) => (a.quantity ?? Infinity) - (b.quantity ?? Infinity));
const toRows = (tiers: Tier[]): Row[] => {
  const rows = tiers.map((t) => ({ key: String(t.quantity), ...t }));
  return tiers.some((t) => t.quantity === 1) ? rows : [{ key: "1", quantity: 1, priceCents: null, active: true }, ...rows];
};

/* Avisos e valores calculados; só entram as linhas já completas. */
function compute(rows: Row[]) {
  const complete = rows.filter((r): r is Row & { quantity: number; priceCents: number } => r.quantity !== null && r.priceCents !== null);
  const info = tierInfo(complete);
  return new Map(complete.map((r, i) => [r.key, info[i]]));
}

export function PriceEditor({ tables, sized, sizes, pokeCents }: { tables: PriceTable[]; sized: Category[]; sizes: Size[]; pokeCents: number | null }) {
  const [editing, setEditing] = useState<{ id: number | null } | null>(null);
  const newSize = useRef<HTMLButtonElement>(null);
  /* Cada tabela tem o seu rascunho e o seu Gravar; a pergunta ao sair da página é uma só. Sair monta-as de novo, limpas. */
  const [unsaved, setUnsaved] = useState<Record<string, boolean>>({});
  const [round, setRound] = useState(0);
  const onDirty = useCallback((key: string, dirty: boolean) => setUnsaved((all) => ({ ...all, [key]: dirty })), []);
  useLeaveGuard(Object.values(unsaved).some(Boolean), () => setRound((n) => n + 1));

  const size = sizes.find((s) => s.id === editing?.id);
  return (
    <div className={`${css.page} ${css.groups}`}>
      <Text size="title" as="h1">Preços e pacotes</Text>
      <section className={css.stack} aria-label="Tamanhos">
        <div className={css.header}><Text as="h2" size="lg" weight="medium">Tamanhos das marmitas</Text><Button size="sm" icon="plus" ref={newSize} onClick={() => setEditing({ id: null })}>Novo tamanho</Button></div>
        <ItemListWithArchive list="mealSizes" label="Tamanhos"
          empty={<EmptyState size="sm" icon="scale" title="Sem tamanhos" description="Cada marmita vende-se num tamanho, com os seus preços e pacotes."
            actions={<Button icon="plus" onClick={() => { newSize.current?.focus(); setEditing({ id: null }); }}>Novo tamanho</Button>} />}
          restoreTo="escondido" onEdit={(id) => setEditing({ id: Number(id) })}
          items={sizes.map((s) => ({ id: String(s.id), name: s.code, state: s.state, detail: <Text size="sm" tone="muted">{s.weightGrams ? `${s.weightGrams} g` : "Sem peso"}</Text> }))} />
      </section>

      {tables.map((table) => <TierTable key={`${round}/${table.key}`} table={table} onDirty={onDirty} />)}

      <section className={css.tight} aria-label="Pokes">
        <Text as="h2" size="lg" weight="medium">Pokes</Text>
        <Text>Preço base: {pokeCents === null ? "por definir" : formatEuro(pokeCents)}. Os pokes não têm pacotes. <Link href="/admin/loja#pokes">Mudar em Loja</Link></Text>
      </section>
      {editing && <SizeDrawer size={size} categories={sized} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TierTable({ table, onDirty }: { table: PriceTable; onDirty: (key: string, dirty: boolean) => void }) {
  const { key, title, hidden, categoryId, sizeId } = table;
  const { draft: rows, version, dirty, setDraft: setRows, discard, saved } = useDraft(toRows(table.tiers), table.version);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({}); // '<linha>.<campo>'
  const root = useErrorFocus<HTMLFieldSetElement>(errors);
  useEffect(() => { onDirty(key, dirty); return () => onDirty(key, false); }, [key, dirty, onDirty]);

  const save = async () => {
    const sorted = sortRows(rows);
    const warnings = [...compute(sorted).values()].flatMap((r) => r.warning ?? []);
    if (warnings.length && !(await confirm({ title: "Gravar com pacotes mais caros?", description: warnings.join(" "), confirmLabel: "Gravar assim", cancelLabel: "Rever" }))) return;
    setSaving(true);
    const result = await run(() => savePriceTables([{ categoryId, sizeId, version, tiers: sorted.map((r) => ({ quantity: r.quantity ?? 0, priceCents: r.priceCents, active: r.active })) }]));
    setSaving(false);
    if (!result.ok) {
      setErrors(Object.fromEntries(Object.entries(result.fields ?? {}).map(([path, message]) => {
        const [, row, field] = path.split(".");
        return [`${sorted[Number(row)].key}.${field}`, message];
      })));
      return toastError(result.error);
    }
    setErrors({});
    saved();
    toast(`Preços de ${title} gravados.${hidden ? "" : " Já estão no site."}`);
  };

  const info = compute(rows);
  const set = (row: string, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === row ? { ...r, ...patch } : r)));
  const remove = async (row: Row) => {
    const name = row.quantity === null ? "esta linha" : `o pacote de ${row.quantity}`;
    if ((row.quantity !== null || row.priceCents !== null) && !(await confirm({ title: `Tirar ${name}?`, description: "Sai da tabela quando gravares. Para o usar mais tarde, desliga-o em vez de o tirar.", confirmLabel: "Tirar" }))) return;
    setRows((rows) => rows.filter((r) => r.key !== row.key));
    if (row.quantity !== null) toastUndo(`${title}: pacote de ${row.quantity} tirado. Falta gravar.`, () => setRows((rows) => sortRows([...rows.filter((r) => r.key !== row.key), row])));
  };
  return (
    <section aria-label={title}>
      <fieldset ref={root} disabled={saving} className={`${css.fields} ${css.tight}`}>
        <div className={css.row}><Text as="h2" size="lg" weight="medium">{title}</Text>{hidden && <Badge variant="flat">Escondido do site</Badge>}</div>
        <table className={css.table}>
          <thead><tr><th scope="col">Quantidade</th><th scope="col">Preço total</th><th scope="col">Por unidade</th><th scope="col">Poupança</th><th scope="col">Ativo</th><th scope="col"><span className="visually-hidden">Tirar</span></th></tr></thead>
          <tbody>
            {rows.map((row) => {
              const single = row.key === "1";
              const values = info.get(row.key);
              const name = row.quantity === null ? "pacote novo" : single ? "1 unidade" : `pacote de ${row.quantity}`;
              const [quantity, price] = [errors[`${row.key}.quantity`], errors[`${row.key}.price`]];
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
                    <td className={css.end}>{!single && <Button size="sm" variant="ghost" icon="trash" aria-label={`${title}, tirar ${name}`} onClick={() => remove(row)} />}</td>
                  </tr>
                  {values?.warning && <tr className={css.noteRow}><td colSpan={6} className={css.note} role="status">{values.warning}</td></tr>}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <div className={css.row}>
          <Button icon="plus" onClick={() => setRows((all) => [...all, { key: `novo-${++created}`, quantity: null, priceCents: null, active: true }])}>Novo pacote<span className="visually-hidden"> em {title}</span></Button>
          <Button variant="fill" color="primary" disabled={!dirty || saving} aria-busy={saving} onClick={save}>{saving ? "A gravar…" : "Gravar"}<span className="visually-hidden"> {title}</span></Button>
          {dirty && <Button variant="ghost" disabled={saving} onClick={() => { discard(); setErrors({}); }}>Descartar<span className="visually-hidden"> alterações em {title}</span></Button>}
        </div>
      </fieldset>
    </section>
  );
}

function SizeDrawer({ size, categories, onClose }: { size?: Size; categories: Category[]; onClose: () => void }) {
  const initial = { code: size?.code ?? "", weightGrams: size?.weightGrams ?? null, prices: {} as Record<number, number | null> };
  const [value, setValue] = useState(initial);
  return (
    <EditDrawer title={size ? `Editar tamanho ${size.code}` : "Novo tamanho"} dirty={JSON.stringify(value) !== JSON.stringify(initial)} onClose={onClose}
      onSave={async () => {
        const result = await saveSize({ id: size?.id ?? null, ...value });
        if (result.ok) toast(size ? `Tamanho ${value.code} gravado.` : `Tamanho ${value.code} criado. Está escondido: ativa-o quando quiseres.`);
        return result;
      }}>
      {(errors) => (
        <>
          <Field label="Nome" error={!!errors.name} hint={errors.name ?? "O que o cliente vê, por exemplo XL."}><Input value={value.code} maxLength={20} onChange={(e) => setValue({ ...value, code: e.target.value })} /></Field>
          <Field label="Peso em gramas" error={!!errors.weight} hint={errors.weight}><NumberInput hideStepper unit="g" min={1} max={10000} value={value.weightGrams} onValueChange={(weightGrams) => setValue({ ...value, weightGrams })} /></Field>
          {!size && categories.map(({ id, name }) => (
            <Field key={id} label={`Preço de 1 marmita: ${name}`} error={!!errors[`price${id}`]} hint={errors[`price${id}`]}>
              <PriceInput value={value.prices[id] ?? null} onChange={(priceCents) => setValue((v) => ({ ...v, prices: { ...v.prices, [id]: priceCents } }))} />
            </Field>
          ))}
          {!size && <Text size="sm" tone="muted">Começa escondido. Os pacotes juntam-se depois, na tabela de cada preço.</Text>}
        </>
      )}
    </EditDrawer>
  );
}
