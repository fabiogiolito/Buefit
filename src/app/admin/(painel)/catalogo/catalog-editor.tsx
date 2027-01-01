"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { startTransition, useOptimistic, useRef, useState } from "react";
import { Banner, Button, EmptyState, Field, Input, Segmented, Select, Tabs, Text, toast } from "uizg";
import { needsReview, type DietInfo } from "@/lib/catalog";
import { describeFilters, hasFilters } from "@/lib/filters";
import { formatEuro } from "@/lib/format";
import { dishKey } from "@/lib/menu";
import type { ItemState } from "../components/actions";
import css from "../components/admin.module.css";
import { DietBadge, DietPicker, noDiets, type Diet } from "../components/diet-picker";
import { ClearFilters, FilterBar } from "../components/filter-bar";
import { ItemList, ItemListWithArchive } from "../components/item-list";
import { PageHeader, SectionHeader } from "../components/page-header";
import { PriceInput } from "../components/price-input";
import { EditDrawer, run, SaveRow, toastError, useDraft, useErrorFocus } from "../components/save";
import { saveCategory, saveGroup, saveItems, type ItemPatch, type Scope } from "./actions";
import { catalogFields, catalogHref, parseCatalogFilters, type CatalogFilters } from "./query";
import { Texture } from "./texture";
import { textures } from "./textures";

export type CatalogItem = {
  id: number; name: string; extraCents: number; diets: DietInfo; state: ItemState;
  code: string | null; icon: string | null; color: string | null; groupId: number | null;
};
export type CatalogList = { key: string; title: string; scope: Scope; items: CatalogItem[]; groups?: { id: number; name: string }[]; nextCode?: string };
type Category = { id: number; name: string; state: ItemState; priceCents: number | null; products: CatalogList };

type Go = (patch: Partial<CatalogFilters>, replace?: boolean) => void;

export function CatalogEditor({ meals, pokes, categories, diets }: { meals: CatalogList[]; pokes: CatalogList[]; categories: Category[]; diets: Diet[] }) {
  const params = useSearchParams().toString();
  /* O separador, a lista e os filtros vivem no URL, mas o catálogo já está todo aqui: mudar o endereço não volta ao servidor. */
  const [filters, setFilters] = useOptimistic(parseCatalogFilters(new URLSearchParams(params)));
  const go: Go = (patch, replace) => startTransition(() => {
    const next = { ...filters, ...patch };
    setFilters(next);
    window.history[replace ? "replaceState" : "pushState"](null, "", catalogHref(location.search, next));
  });
  const [editing, setEditing] = useState<{ id: number | null } | null>(null);
  const shown = categories.filter((c) => c.state !== "arquivado");
  const category = shown.find((c) => String(c.id) === filters.tab);
  const tab = category || ["pokes", "categorias"].includes(filters.tab) ? filters.tab : "marmitas";
  const lists = tab === "marmitas" ? meals : tab === "pokes" ? pokes : category ? [category.products] : [];
  const list = lists.find((l) => l.key === filters.list) ?? lists[0];
  const target = categories.find((c) => c.id === editing?.id);
  return (
    <div className={css.page}>
      <PageHeader title="Catálogo" />
      <Tabs aria-label="Catálogo" value={tab} onChange={(tab) => go({ tab, list: "", search: "" }, true)} items={[
        { value: "marmitas", label: "Marmitas" }, { value: "pokes", label: "Pokes" },
        ...shown.map((c) => ({ value: String(c.id), label: c.name })), { value: "categorias", label: "Categorias" },
      ]} />
      {category && <CategoryNote category={category} onEdit={() => setEditing({ id: category.id })} />}
      {lists.length > 1 && <Segmented aria-label="Lista" className={css.segmented} value={list.key} onChange={(key) => go({ list: key, search: "" }, true)} items={lists.map((l) => ({ value: l.key, label: l.title }))} />}
      {list ? <ListPanel key={list.key} list={list} diets={diets} filters={filters} go={go} /> : (
        <div className={css.stack}>
          <ItemListWithArchive list="categories" label="Categorias"
            empty={<EmptyState size="sm" icon="salad" title="Ainda não há categorias" description="Servem para vender o que não muda todas as semanas, como as sobremesas." />}
            onEdit={(id) => setEditing({ id: Number(id) })}
            items={categories.map((c) => ({ id: String(c.id), name: c.name, state: c.state, detail: <Text size="sm" tone="muted">{c.priceCents === null ? "Sem preço" : `${formatEuro(c.priceCents)} por unidade`} · {c.products.items.filter((p) => p.state === "ativo").length} ativos</Text> }))} />
          <div className={css.row}><Button icon="plus" onClick={() => setEditing({ id: null })}>Nova categoria</Button></div>
          <Text size="sm" tone="muted">As sopas e os sumos mudam todas as semanas: estão no <Link href="/admin/menu" className={css.link}>menu da semana</Link>.</Text>
        </div>
      )}
      {editing && <CategoryDrawer category={target} onClose={() => setEditing(null)} onCreated={(id) => go({ tab: String(id), list: "", search: "" }, true)} />}
    </div>
  );
}

function CategoryNote({ category, onEdit }: { category: Category; onEdit: () => void }) {
  const missing = [category.priceCents === null && "um preço por unidade", !category.products.items.some((p) => p.state === "ativo") && "um produto ativo"].filter(Boolean).join(" e ");
  return (
    <>
      <div className={css.row}>
        <Text>{category.priceCents === null ? "Sem preço por unidade" : `${formatEuro(category.priceCents)} por unidade`}{category.state === "escondido" ? " · categoria escondida" : ""}</Text>
        <Button size="sm" icon="edit" onClick={onEdit}>Editar categoria</Button>
        <Button size="sm" variant="ghost" href="/admin/precos">Pacotes</Button>
      </div>
      {missing && <Banner color="warning" title={`Ainda não aparece na loja: falta ${missing}.`} />}
    </>
  );
}

function CategoryDrawer({ category, onClose, onCreated }: { category?: Category; onClose: () => void; onCreated: (id: number) => void }) {
  const initial = { name: category?.name ?? "", priceCents: category?.priceCents ?? null };
  const [value, setValue] = useState(initial);
  return (
    <EditDrawer title={category ? `Editar ${category.name}` : "Nova categoria"} dirty={JSON.stringify(value) !== JSON.stringify(initial)} onClose={onClose}
      onSave={async () => {
        const result = await saveCategory({ id: category?.id ?? null, ...value });
        if (result.ok) {
          toast(category ? `${value.name}: gravada.` : `${value.name}: criada. Junta um produto para aparecer na loja.`);
          if (!category) onCreated(result.data);
        }
        return result;
      }}>
      {(errors) => (
        <>
          <Field label="Nome" error={!!errors.name} hint={errors.name}><Input value={value.name} maxLength={60} onChange={(e) => setValue({ ...value, name: e.target.value })} /></Field>
          <Field label="Preço por unidade" error={!!errors.price} hint={errors.price ?? "Os pacotes definem-se em Preços e pacotes."}><PriceInput value={value.priceCents} onChange={(priceCents) => setValue({ ...value, priceCents })} /></Field>
        </>
      )}
    </EditDrawer>
  );
}

function ListPanel({ list, diets, filters, go }: { list: CatalogList; diets: Diet[]; filters: CatalogFilters; go: Go }) {
  const newButton = useRef<HTMLButtonElement>(null);
  const [quick, setQuick] = useState(false);
  const [grouping, setGrouping] = useState(false);
  const [editing, setEditing] = useState<{ id: number | null } | null>(null);
  const { search, state, unconfirmed } = filters;
  const needle = dishKey(search);
  const items = list.items.filter((i) => (state ? i.state === state : i.state !== "arquivado") && (!unconfirmed || needsReview(i.diets, diets))
    && (!search || (needle && dishKey(i.name).includes(needle)) || i.code?.toLowerCase() === search.toLowerCase()));
  const fields = catalogFields(filters);
  const filtered = hasFilters(search, fields);
  const clear = () => go({ search: "", state: null, unconfirmed: false });
  const sections = list.groups?.length
    ? [...list.groups, { id: null, name: "Sem grupo" }].map((g) => ({ ...g, items: items.filter((i) => i.groupId === g.id) })).filter((g) => g.items.length)
    : [{ id: null, name: "", items }];
  const edited = list.items.find((i) => i.id === editing?.id);

  if (quick) return <QuickEdit list={list} onClose={() => setQuick(false)} />;
  return (
    <div className={css.stack}>
      <FilterBar fields={fields} search={search} searchLabel={`Procurar em ${list.title}`} placeholder="Procurar pelo nome"
        onSearch={(text, replace) => go({ search: text }, replace)} onClear={clear}
        onChange={(key, value, text) => go({ search: text, ...(key === "estado" ? { state: value as ItemState | null } : { unconfirmed: value !== null }) })} />
      <div className={css.header}>
        <Text size="sm" tone="muted" role="status">{items.length === 1 ? "1 item" : `${items.length} itens`}</Text>
        <div className={css.row}>
        <Button size="sm" variant="ghost" icon="table" onClick={() => setQuick(true)}>Edição rápida</Button>
        {list.groups && <Button size="sm" variant="ghost" icon="layoutList" aria-expanded={grouping} onClick={() => setGrouping(!grouping)}>Grupos</Button>}
        <Button ref={newButton} variant="fill" color="primary" icon="plus" onClick={() => setEditing({ id: null })}>Novo</Button>
        </div>
      </div>
      {grouping && <Groups list={list} onClose={() => setGrouping(false)} />}
      {!items.length && (filtered
        ? <EmptyState size="sm" icon="search" title="Nenhum item corresponde" description={describeFilters(search, fields)} actions={<ClearFilters onClear={clear} />} />
        : <EmptyState size="sm" icon="salad" title={`Ainda não há itens em ${list.title}`} description={list.items.length ? "Só há itens arquivados. Para os veres, filtra por Estado: Arquivado." : "O que criares aqui aparece na loja."}
            actions={<Button icon="plus" onClick={() => { newButton.current?.focus(); setEditing({ id: null }); }}>Novo</Button>} />
      )}
      {sections.map((section) => section.items.length > 0 && (
        <section key={section.id ?? "sem"} className={css.tight} aria-label={section.name || list.title}>
          {section.name && <Text as="h2" size="lg" weight="medium">{section.name}</Text>}
          <ItemList list={list.scope.list} label={section.name || list.title} sortable={!filtered} onEdit={(id) => setEditing({ id: Number(id) })}
            items={section.items.map((i) => ({
              id: String(i.id), name: i.name, state: i.state,
              leading: i.icon ? <Texture icon={i.icon} className={css.texture} /> : i.color ? <span className={css.texture} style={{ background: i.color }} aria-hidden /> : undefined,
              detail: (
                <div className={css.details}>
                  {(i.extraCents > 0 || i.code) && <Text size="sm" tone="muted">{[i.code, i.extraCents > 0 && `+${formatEuro(i.extraCents)}`].filter(Boolean).join(" · ")}</Text>}
                  <DietBadge value={i.diets} diets={diets} />
                </div>
              ),
            }))} />
        </section>
      ))}
      {editing && <ItemDrawer list={list} item={edited} diets={diets} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ItemDrawer({ list, item, diets, onClose }: { list: CatalogList; item?: CatalogItem; diets: Diet[]; onClose: () => void }) {
  const { list: kind } = list.scope;
  const [initial] = useState<Omit<ItemPatch, "id">>(() => ({
    name: item?.name ?? "", extraCents: item?.extraCents ?? 0, diets: item?.diets ?? noDiets,
    ...(kind === "ingredients" && { icon: item?.icon ?? null, groupId: item?.groupId ?? list.groups?.[0]?.id ?? null }),
    ...(kind === "pokeOptions" && list.scope.parent === "ingrediente" && { color: item?.color ?? null }),
  }));
  const [value, setValue] = useState(initial);
  const set = (patch: typeof value) => setValue((v) => ({ ...v, ...patch }));
  const key = dishKey(value.name ?? "");
  const twin = key && list.items.find((i) => i.id !== item?.id && dishKey(i.name) === key);
  const colors = [...new Set(list.items.flatMap((i) => (i.color ? [i.color] : [])))];
  const id = item?.id ?? "novo";
  return (
    <EditDrawer title={item ? `Editar ${item.name}` : `Novo em ${list.title}`} dirty={JSON.stringify(value) !== JSON.stringify(initial)} onClose={onClose}
      onSave={async () => {
        const result = await saveItems(list.scope, [{ id: item?.id ?? null, ...value }], diets.map((d) => d.key));
        if (result.ok) toast(item?.state === "escondido" || item?.state === "arquivado" ? `${value.name}: gravado.` : `${value.name}: gravado. Já está no site.`);
        return result;
      }}>
      {(errors) => (
        <>
          <Field label="Nome" error={!!errors[`${id}.name`]} hint={errors[`${id}.name`] ?? (twin ? `Já existe “${twin.name}” nesta lista${twin.state === "ativo" ? "" : ` (${twin.state})`}.` : undefined)}>
            <Input value={value.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Preço extra" error={!!errors[`${id}.extraCents`]} hint={errors[`${id}.extraCents`] ?? "Soma ao preço base. 0,00 € se não tiver."}>
            <PriceInput value={value.extraCents ?? null} onChange={(extraCents) => set({ extraCents })} />
          </Field>
          {kind === "ingredients" && (
            <>
              <Field label="Grupo">
                <Select block value={String(value.groupId ?? "")} onChange={(e) => set({ groupId: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Sem grupo</option>
                  {list.groups?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </Select>
              </Field>
              <Field label="Código" hint={item ? "Não muda." : "Automático."}><Input value={item?.code ?? list.nextCode ?? ""} readOnly /></Field>
            </>
          )}
          <DietPicker value={value.diets!} diets={diets} onChange={(next) => set({ diets: next })} />
          {kind === "ingredients" && (
            <div className={css.tight} role="group" aria-label="Ícone">
              <Text weight="medium">Ícone</Text>
              {errors[`${id}.icon`] && <Text className={css.error}>{errors[`${id}.icon`]}</Text>}
              <div className={css.swatches}>
                {Object.entries(textures).map(([icon, name]) => (
                  <label key={icon} className={css.swatch}>
                    <input type="radio" name="icon" checked={value.icon === icon} onChange={() => set({ icon })} />
                    <Texture icon={icon} className={css.sample} />
                    {name}
                  </label>
                ))}
              </div>
            </div>
          )}
          {value.color !== undefined && (
            <div className={css.tight}>
              <Field label="Cor no site"><input id="poke-color" type="color" className={css.color} value={value.color ?? "#cccccc"} onChange={(e) => set({ color: e.target.value.toUpperCase() })} /></Field>
              <div className={css.row} role="group" aria-label="Cores já usadas">
                {colors.map((color) => <button key={color} type="button" className={css.dot} style={{ background: color }} aria-label={`Usar a cor ${color}`} aria-pressed={value.color === color} onClick={() => set({ color })} />)}
              </div>
            </div>
          )}
        </>
      )}
    </EditDrawer>
  );
}

function Groups({ list, onClose }: { list: CatalogList; onClose: () => void }) {
  const [editing, setEditing] = useState<{ id: number | null; name: string } | null>(null);
  const [name, setName] = useState("");
  const open = (id: number | null, current: string) => { setEditing({ id, name: current }); setName(current); };
  if (editing) return (
    <EditDrawer key="nome" title={editing.id === null ? "Novo grupo" : `Mudar o nome de ${editing.name}`} dirty={name !== editing.name} onClose={() => setEditing(null)}
      onSave={() => saveGroup(Number(list.scope.parent), editing.id, name)}>
      {(errors) => <Field label="Nome" error={!!errors.name} hint={errors.name}><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>}
    </EditDrawer>
  );
  return (
    <section className={css.panel} aria-label={`Grupos de ${list.title}`}>
      <div className={css.header}>
        <Text as="h2" weight="medium">Grupos de {list.title}</Text>
        <div className={css.row}><Button size="sm" icon="plus" onClick={() => open(null, "")}>Novo grupo</Button><Button size="sm" variant="ghost" onClick={onClose}>Fechar</Button></div>
      </div>
      {!list.groups!.length && <EmptyState size="sm" icon="layoutList" title="Ainda não há grupos" description="Juntam os ingredientes parecidos por baixo de um título." />}
      <ItemList list="ingredientGroups" label="Grupos" states={false} onEdit={(id) => open(Number(id), list.groups!.find((g) => String(g.id) === id)!.name)}
        items={list.groups!.map((g) => ({ id: String(g.id), name: g.name, state: "ativo", detail: <Text size="sm" tone="muted">{list.items.filter((i) => i.groupId === g.id && i.state !== "arquivado").length} ingredientes</Text> }))} />
    </section>
  );
}

type QuickRow = { id: number; name: string; extraCents: number | null; active: boolean };

/* Todas as linhas editáveis e um só Gravar, que envia o que mudou e grava tudo ou nada. */
function QuickEdit({ list, onClose }: { list: CatalogList; onClose: () => void }) {
  const rows: QuickRow[] = list.items.filter((i) => i.state !== "arquivado").map((i) => ({ id: i.id, name: i.name, extraCents: i.extraCents, active: i.state === "ativo" }));
  const { draft, base, dirty, setDraft, discard, saved } = useDraft(rows, JSON.stringify(rows));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const root = useErrorFocus<HTMLFieldSetElement>(errors);
  const set = (id: number, patch: Partial<QuickRow>) => setDraft((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const save = async () => {
    setSaving(true);
    const changes = draft.flatMap((row): ItemPatch[] => {
      const old = base.find((r) => r.id === row.id)!;
      const patch = Object.fromEntries(Object.entries(row).filter(([k, v]) => v !== old[k as keyof QuickRow]));
      return Object.keys(patch).length ? [{ ...patch, id: row.id }] : [];
    });
    const result = await run(() => saveItems(list.scope, changes, []));
    setSaving(false);
    setErrors(result.ok ? {} : result.fields ?? {});
    if (!result.ok) return toastError(result.error);
    saved();
    toast(`${changes.length === 1 ? "1 item gravado" : `${changes.length} itens gravados`}. Já está no site.`);
  };
  // A lista é comprida: o mesmo Gravar no princípio e no fim.
  const bar = <SaveRow dirty={dirty} saving={saving} what={list.title} onSave={save} onDiscard={() => { discard(); setErrors({}); }} />;
  return (
    <div className={css.stack}>
      <SectionHeader title={`Edição rápida: ${list.title}`}>{!dirty && <Button variant="ghost" icon="chevronLeft" onClick={onClose}>Voltar à lista</Button>}{bar}</SectionHeader>
      <fieldset ref={root} disabled={saving} className={css.fields}>
        <table className={css.table}>
          <thead><tr><th scope="col">Nome</th><th scope="col">Preço extra</th><th scope="col">Estado</th></tr></thead>
          <tbody>
            {draft.map((row) => {
              const old = base.find((r) => r.id === row.id)?.name ?? row.name;
              const [name, extra] = [errors[`${row.id}.name`], errors[`${row.id}.extraCents`]];
              return (
                <tr key={row.id}>
                  <td className={css.full}><Field error={!!name} hint={name}><Input aria-label={`Nome de ${old}`} maxLength={120} value={row.name} onChange={(e) => set(row.id, { name: e.target.value })} /></Field></td>
                  <td className={css.short}><Field error={!!extra} hint={extra}><PriceInput aria-label={`Preço extra de ${old}`} value={row.extraCents} onChange={(extraCents) => set(row.id, { extraCents })} /></Field></td>
                  <td className={css.short}><Select aria-label={`Estado de ${old}`} block value={row.active ? "ativo" : "escondido"} onChange={(e) => set(row.id, { active: e.target.value === "ativo" })} options={[{ value: "ativo", label: "Ativo" }, { value: "escondido", label: "Escondido" }]} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </fieldset>
      {bar}
    </div>
  );
}
