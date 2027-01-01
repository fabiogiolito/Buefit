"use client";

import { useRef, useState, type ReactNode } from "react";
import { Autocomplete, Banner, Button, Collapsible, confirm, Dropdown, EmptyState, Field, ListItem, Modal, Segmented, SortableList, Text, Textarea, toast, type Option } from "uizg";
import { needsReview, type DietInfo } from "@/lib/catalog";
import { formatMoment, fromLisbonInput } from "@/lib/dates";
import type { DeliveryPlan } from "@/lib/delivery";
import { formatEuro } from "@/lib/format";
import { activeMenu, cleanDishes, dishKey, inPeriod, isPeriod, menuState, menuWarnings, type MenuDates, type MenuState, type MenuTimes } from "@/lib/menu";
import css from "../../components/admin.module.css";
import { DietBadge, DietPicker, noDiets, type Diet } from "../../components/diet-picker";
import { PageHeader, SectionHeader } from "../../components/page-header";
import { PriceInput } from "../../components/price-input";
import { run, SaveRow, toastError, toastUndo, useClosing, useDraft, useErrorFocus } from "../../components/save";
import { saveMenu, unpublishMenu, type MenuItemInput } from "../actions";
import { PeriodFields } from "../period-fields";
import { StateBadge } from "../state-badge";

export type Suggestion = { categoryId: number; name: string; week: string; diets: DietInfo };
type Dish = Omit<MenuItemInput, "id"> & { id: number | null; key: string };
type Section = { id: number; name: string; meals: boolean; prices: { label: string; cents: number | null }[] };
type Menu = { id: number; label: string; status: "rascunho" | "publicado"; version: string; state: MenuState; text: string; dates: MenuDates; orderDates: string[] };
type Other = MenuTimes & { label: string }; // os outros menus publicados

let created = 0;
const newDish = (categoryId: number, name = "", diets: DietInfo = noDiets): Dish => ({ key: `novo-${++created}`, id: null, categoryId, name, extraCents: 0, diets });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function MenuEditor({ menu, others, plan, now, items, sections, diets, suggestions }: { menu: Menu; others: Other[]; plan: DeliveryPlan; now: Date; items: Omit<Dish, "key">[]; sections: Section[]; diets: Diet[]; suggestions: Suggestion[] }) {
  const { draft: { dishes: draft, ...dates }, base, dirty, version, setDraft: setAll, discard, saved } = useDraft<MenuDates & { dishes: Dish[] }>(
    { ...menu.dates, dishes: items.map((i) => ({ ...i, key: String(i.id) })) }, menu.version);
  const setDraft = (update: (dishes: Dish[]) => Dish[]) => setAll((all) => ({ ...all, dishes: update(all.dishes) }));
  const { state } = menu;
  /* Como fica depois de publicar, com as datas do ecrã. null: faltam datas. */
  const ordersFrom = fromLisbonInput(dates.ordersFrom);
  const planned: MenuTimes | null = ordersFrom && isPeriod(dates) ? { id: menu.id, status: "publicado", startsOn: dates.startsOn, endsOn: dates.endsOn, ordersFrom } : null;
  const published = planned && menuState(planned, [...others, planned], plan, now);
  const warnings = planned ? menuWarnings(planned, [...others, planned], plan, now) : [];
  const live = activeMenu(others, now); // o que está, ou voltaria a estar, no site sem este
  const [errors, setErrors] = useState<Record<string, string>>({}); // por chave do prato: 'novo-3.name'
  const [saving, setSaving] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const form = useErrorFocus<HTMLFieldSetElement>(errors);
  const readOnly = state === "terminado" && !correcting;
  const mealsId = sections.find((s) => s.meals)?.id;
  const meals = draft.filter((d) => d.categoryId === mealsId);

  // Pela ordem das secções, que é também a ordem dos erros no ecrã.
  const ordered = sections.flatMap((s) => draft.filter((d) => d.categoryId === s.id));
  const change = (key: string, patch: Partial<Dish>) => setDraft((all) => all.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const save = async (publishNow = false) => {
    if (saving) return;
    if ((dates.startsOn !== base.startsOn || dates.endsOn !== base.endsOn) && menu.orderDates.length && isPeriod(dates)) {
      const outside = menu.orderDates.filter((date) => !inPeriod(date, dates)).length;
      const ok = await confirm({
        title: "Mudar os dias de entrega deste menu?",
        description: `Já tem ${plural(menu.orderDates.length, "pedido", "pedidos")}, que não ${menu.orderDates.length === 1 ? "muda" : "mudam"}. ${outside ? `${plural(outside, "fica", "ficam")} com a entrega fora das datas novas.` : "As entregas continuam todas dentro das datas novas."}`,
        confirmLabel: "Mudar as datas",
      });
      if (!ok) return;
    }
    setSaving(true);
    const result = await run(() => saveMenu(menu.id, version, dates, ordered.map(({ id, categoryId, name, extraCents, diets }) => ({ id, categoryId, name, extraCents, diets })), diets.map((d) => d.key), publishNow));
    setSaving(false);
    if (!result.ok) {
      setErrors(Object.fromEntries(Object.entries(result.fields ?? {}).map(([path, message]) => {
        const [index, field] = path.split(".");
        if (!field) return [path, message]; // startsOn, endsOn, ordersFrom
        return [`${ordered[Number(index)].key}.${field}`, message];
      })));
      return toastError(result.error);
    }
    setErrors({});
    saved();
    toast({ title: publishNow ? "Menu publicado." : "Menu gravado.", description: publishNow || menu.status === "publicado" ? published?.text : "Está em rascunho.", color: "success" });
  };

  const publish = async () => {
    if (!meals.length) return toastError("Junta pelo menos uma marmita antes de publicar.");
    if (!planned || !published) return toastError("Confirma os dias de entrega e quando começa a aceitar encomendas.");
    const pending = draft.filter((d) => needsReview(d.diets, diets)).length;
    const ok = await confirm({
      title: "Publicar este menu?",
      description: (
        <>
          {plural(meals.length, "marmita", "marmitas")} e {plural(draft.length - meals.length, "sopa ou sumo", "sopas e sumos")}.{" "}
          {pending > 0 && `${plural(pending, "item está", "itens estão")} por classificar: no site não aparecem como seguros para nenhuma dieta. `}
          {published.state === "no-site" ? `Entra já no site${live ? ` e substitui ${live.label}, que deixa de aceitar encomendas` : ""}.`
            : published.state === "agendado" ? `Entra no site e começa a aceitar encomendas ${formatMoment(planned.ordersFrom)}. Nessa altura substitui o que lá estiver.`
            : published.state === "em-entrega" ? "Não vai aparecer no site, porque já lá está um menu com entregas mais tarde."
            : "As entregas deste menu já passaram, por isso não vai aparecer no site."}
          {warnings.map((text) => ` ${text}`)}
        </>
      ),
      confirmLabel: "Publicar",
    });
    if (ok) save(true);
  };
  const unpublish = async () => {
    const ok = await confirm({
      title: "Voltar a rascunho?", description: state === "no-site" ? `Este menu sai já do site, que ${live ? `volta a mostrar ${live.label}` : "fica sem menu da semana até publicares outro"}.`
        : state === "agendado" ? "Deixa de estar marcado para entrar no site." : "Este menu já não está no site, por isso nada muda para os clientes.",
      confirmLabel: "Voltar a rascunho",
    });
    if (!ok) return;
    const result = await run(() => unpublishMenu(menu.id));
    if (result.ok) toast("O menu voltou a rascunho.");
    else toastError(result.error);
  };

  /* O menu grava-se inteiro: o mesmo botão no fim de cada grupo, com o nome a dizê-lo. */
  const saveRow = (children?: ReactNode) => <SaveRow label="Gravar menu" dirty={dirty} saving={saving} onSave={() => save()} onDiscard={() => { discard(); setErrors({}); }}>{children}</SaveRow>;

  return (
    <div className={css.page}>
      <PageHeader title={menu.label} back={{ href: "/admin/menu", label: "Menu da semana" }} badges={<StateBadge state={state} />} note={<>{menu.text}{readOnly && " Toca em Corrigir para o editar."}</>}>
          <Button variant="ghost" icon="eye" onClick={() => setPreviewing(true)}>Pré-visualizar</Button>
          {readOnly && <Button icon="edit" onClick={() => setCorrecting(true)}>Corrigir</Button>}
          {!readOnly && menu.status === "rascunho" && <Button variant="fill" color="primary" disabled={saving} onClick={publish}>{dirty ? "Gravar e publicar" : "Publicar"}</Button>}
          {!readOnly && menu.status === "publicado" && <Button disabled={saving || dirty} title={dirty ? "Grava ou descarta as alterações primeiro" : undefined} onClick={unpublish}>Voltar a rascunho</Button>}
      </PageHeader>

      <fieldset ref={form} disabled={saving} className={`${css.fields} ${css.page} ${readOnly ? "" : css.groups}`}>
        {!readOnly && (
          <section className={css.stack} aria-label="Datas">
            <SectionHeader title="Datas" />
            <PeriodFields value={dates} errors={errors} plan={plan} onChange={(change) => setAll((all) => ({ ...all, ...change }))} />
            {warnings.map((text) => <Banner key={text} color="warning" title={text} />)}
            {saveRow()}
          </section>
        )}
        {sections.map((section) => (
          <DishSection key={section.id} section={section} dishes={draft.filter((d) => d.categoryId === section.id)} readOnly={readOnly} diets={diets} errors={errors} saveRow={saveRow}
            suggestions={suggestions.filter((s) => s.categoryId === section.id)} change={change}
            replace={(dishes) => setDraft((all) => [...all.filter((d) => d.categoryId !== section.id), ...dishes])}
            restore={(dish, index) => setDraft((all) => {
              const own = all.filter((d) => d.categoryId === section.id && d.key !== dish.key);
              own.splice(index, 0, dish);
              return [...all.filter((d) => d.categoryId !== section.id), ...own];
            })} />
        ))}
      </fieldset>
      <Modal open={previewing} onClose={() => setPreviewing(false)} hideClose size="lg" title="Como o cliente vê" description={menu.label} footer={<Button onClick={() => setPreviewing(false)}>Fechar</Button>}>
        <Preview sections={sections} dishes={draft} diets={diets} />
      </Modal>
    </div>
  );
}

function DishSection({ section, dishes, readOnly, diets, errors, suggestions, saveRow, change, replace, restore }: {
  section: Section; dishes: Dish[]; readOnly: boolean; diets: Diet[]; errors: Record<string, string>; suggestions: Suggestion[];
  saveRow: (children?: ReactNode) => ReactNode; change: (key: string, patch: Partial<Dish>) => void; replace: (dishes: Dish[]) => void; restore: (dish: Dish, index: number) => void;
}) {
  const [pasting, setPasting] = useState(false);
  const root = useRef<HTMLElement>(null);
  const pasteButton = useRef<HTMLButtonElement>(null);
  const keys = dishes.map((d) => dishKey(d.name));
  const repeated = new Set(keys.filter((k, i) => k && keys.indexOf(k) !== i));
  const move = (index: number, by: number) => {
    const next = [...dishes];
    next.splice(index + by, 0, ...next.splice(index, 1));
    replace(next);
  };
  const add = () => {
    replace([...dishes, newDish(section.id)]);
    requestAnimationFrame(() => [...(root.current?.querySelectorAll<HTMLInputElement>("[data-dish] input[role=combobox]") ?? [])].at(-1)?.focus());
  };
  return (
    <section ref={root} className={css.stack} aria-label={section.name}>
      <SectionHeader title={section.name} count={dishes.length}>{!readOnly && <Button ref={pasteButton} size="sm" icon="clipboardPaste" onClick={() => setPasting(true)}>Colar lista</Button>}</SectionHeader>
      {!dishes.length && (section.meals
        ? <EmptyState size="sm" icon="utensils" title={readOnly ? "Este menu não tem pratos" : "Ainda sem pratos"} description={readOnly ? "Toca em Corrigir para juntar os que faltam." : "Cola a lista da semana ou junta um a um."}
            actions={!readOnly && <Button icon="clipboardPaste" onClick={() => { pasteButton.current?.focus(); setPasting(true); }}>Colar lista</Button>} />
        : <EmptyState size="sm" icon="utensils" title="Secção vazia" description="Não aparece no site." />)}
      {readOnly ? (
        <ol className={css.dishes}>{dishes.map((d) => <li key={d.key}>{d.name}{d.extraCents ? ` (+${formatEuro(d.extraCents)})` : ""}<DietBadge value={d.diets} diets={diets} /></li>)}</ol>
      ) : (
        <SortableList aria-label={section.name} handle items={dishes} getId={(d) => d.key} getLabel={(d) => d.name || "prato sem nome"} onReorder={replace}
          renderItem={(dish, { handleProps }) => {
            const index = dishes.findIndex((d) => d.key === dish.key);
            return (
              <DishRow dish={dish} number={index + 1} meals={section.meals} diets={diets} errors={errors} suggestions={suggestions} repeated={repeated.has(dishKey(dish.name))}
                change={(patch) => change(dish.key, patch)}
                grip={<Button {...handleProps} aria-label={`Reordenar ${dish.name || "prato sem nome"}: arrasta ou usa Alt e as setas`} />}
                menu={
                  <Dropdown icon="more" hideChevron variant="ghost" size="sm" align="right" triggerLabel={`Mais opções de ${dish.name || "prato sem nome"}`}>
                    <ListItem icon="arrowUp" label="Mover para cima" disabled={index === 0} onClick={() => move(index, -1)} />
                    <ListItem icon="arrowDown" label="Mover para baixo" disabled={index === dishes.length - 1} onClick={() => move(index, 1)} />
                    <ListItem icon="x" label="Tirar do menu" onClick={() => {
                      replace(dishes.filter((d) => d.key !== dish.key));
                      toastUndo(`${dish.name || "Linha vazia"}: fora do menu quando gravares.`, () => restore(dish, index));
                    }} />
                  </Dropdown>
                } />
            );
          }} />
      )}
      {!readOnly && saveRow(<Button icon="plus" onClick={add}>{section.meals ? "Juntar prato" : "Juntar"}{!section.meals && <span className="visually-hidden"> a {section.name}</span>}</Button>)}
      {pasting && <PasteDialog section={section} dishes={dishes} suggestions={suggestions} onApply={replace} onClose={() => setPasting(false)} />}
    </section>
  );
}

function DishRow({ dish, number, meals, diets, errors, suggestions, repeated, change, grip, menu }: {
  dish: Dish; number: number; meals: boolean; diets: Diet[]; errors: Record<string, string>; suggestions: Suggestion[]; repeated: boolean;
  change: (patch: Partial<Dish>) => void; grip: React.ReactNode; menu: React.ReactNode;
}) {
  const start = useRef<{ name: string; diets: DietInfo } | null>(null);
  const [options] = useState(() => suggestions.map((s) => ({ value: s.name, label: s.name, description: `Última vez: ${s.week}`, search: dishKey(s.name) })));
  const [load] = useState(() => async (query: string): Promise<Option[]> => {
    const words = dishKey(query).split(" ");
    return options.filter((o) => words.every((w) => o.search.includes(w))).slice(0, 8);
  });
  const nameError = errors[`${dish.key}.name`];
  const extraError = errors[`${dish.key}.extraCents`];
  const extra = <PriceInput aria-label={`Preço extra de ${dish.name || "prato sem nome"}`} prepend="+" value={dish.extraCents} onChange={(extraCents) => change({ extraCents })} />;
  return (
    <div className={css.item} style={{ alignItems: "start" }} data-dish>
      {grip}
      <div className={`${css.grow} ${css.tight}`}>
        <div className={css.row} style={{ alignItems: "start" }}>
          {/* O Autocomplete só entrega o texto livre ao sair do campo: lê-se cada letra aqui, para o Gravar e os nomes repetidos aparecerem logo. */}
          <div className={css.grow} style={{ flexBasis: 220 }}
            onInput={(e) => change({ name: (e.target as HTMLInputElement).value })}
            onFocusCapture={() => { start.current = { name: dish.name, diets: dish.diets }; }}
            onBlurCapture={() => {
              const before = start.current;
              start.current = null;
              // Outro nome pode ser outro prato: não herda "adequado" sem alguém confirmar.
              if (!before?.name.trim() || dish.diets.violates === null || dish.diets !== before.diets || dishKey(before.name) === dishKey(dish.name)) return;
              change({ diets: noDiets });
              toast({ title: "O nome mudou, por isso este prato ficou por classificar.", duration: 10000, actions: (dismiss) => <Button size="sm" onClick={() => { dismiss(); change({ diets: before.diets }); }}>Manter as dietas</Button> });
            }}>
            <Field error={!!nameError} hint={nameError}>
              <Autocomplete aria-label={`${meals ? "Prato" : "Nome"} ${number}`} maxLength={200} loadOptions={load} minQuery={2} allowCreate
                createLabel={(q) => `Usar “${q}”`} emptyText="Sem sugestões" value={{ value: dish.name, label: dish.name }}
                onCreate={(name) => change({ name })}
                onChange={(option) => {
                  const picked = option && suggestions.find((s) => s.name === option.value);
                  if (!picked) return;
                  start.current = { name: picked.name, diets: picked.diets };
                  change({ name: picked.name, diets: picked.diets });
                }} />
            </Field>
          </div>
          {!meals && <div style={{ width: 130 }}><Field error={!!extraError} hint={extraError}>{extra}</Field></div>}
        </div>
        {repeated && <Text size="sm" style={{ color: "var(--color-warning)" }}>Este nome aparece mais do que uma vez nesta semana.</Text>}
        <Collapsible trigger={({ open, triggerProps }) => (
          <div className={css.row}><DietBadge value={dish.diets} diets={diets} /><Button {...triggerProps} size="sm" variant="ghost" trailingIcon={open ? "chevronUp" : "chevronDown"}>{open ? "Fechar" : "Dietas"}<span className="visually-hidden"> de {dish.name}</span></Button></div>
        )}>
          <div className={css.tight}>
            <DietPicker value={dish.diets} diets={diets} onChange={(value) => change({ diets: value })} />
            {meals && <Field label="Preço extra" hint={extraError ?? "Soma ao preço da marmita. Normalmente 0,00 €."} error={!!extraError}>{extra}</Field>}
          </div>
        </Collapsible>
        {meals && !!dish.extraCents && <Text size="sm" tone="muted">Extra: +{formatEuro(dish.extraCents)}</Text>}
        {meals && extraError && <Text size="sm" className={css.error}>Preço extra: {extraError}</Text>}
      </div>
      {menu}
    </div>
  );
}

function PasteDialog({ section, dishes, suggestions, onApply, onClose }: { section: Section; dishes: Dish[]; suggestions: Suggestion[]; onApply: (dishes: Dish[]) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState("juntar");
  const [open, close] = useClosing(onClose);
  const names = cleanDishes(text);
  const known = new Map(suggestions.map((s) => [dishKey(s.name), s]));
  const matches = names.filter((n) => known.has(dishKey(n))).length;
  const apply = () => {
    const added = names.map((name) => newDish(section.id, name, known.get(dishKey(name))?.diets));
    // Ao substituir, um prato que já lá estava mantém a sua linha, com dietas e preço.
    const kept = new Map(dishes.map((d) => [dishKey(d.name), d]));
    const reuse = (dish: Dish) => { const old = kept.get(dishKey(dish.name)); kept.delete(dishKey(dish.name)); return old ? { ...old, name: dish.name } : dish; };
    onApply(mode === "substituir" ? added.map(reuse) : [...dishes.filter((d) => d.name.trim()), ...added]);
    close();
  };
  return (
    <Modal open={open} onClose={close} hideClose size="lg" dismissible={false} title={`Colar lista: ${section.name}`} footer={
      <>
        <Button variant="ghost" onClick={close}>Cancelar</Button>
        <Button variant="fill" color="primary" disabled={!names.length} onClick={apply}>{mode === "substituir" ? "Substituir por" : "Acrescentar"} {names.length}</Button>
      </>
    }>
      <div className={css.stack}>
        <Field label="Um por linha" hint="Os números, marcas e vírgulas a mais tiram-se sozinhos."><Textarea value={text} onChange={(e) => setText(e.target.value)} minHeight="9em" /></Field>
        {dishes.length > 0 && (
          <Segmented aria-label="O que fazer com os que já estão" block value={mode} onChange={setMode}
            items={[{ value: "juntar", label: `Acrescentar aos ${dishes.length}` }, { value: "substituir", label: "Substituir tudo" }]} />
        )}
        {names.length > 0 && (
          <div className={css.tight}>
            <Text weight="medium" role="status">Vai ficar assim ({names.length}):</Text>
            <ol className={css.dishes} style={{ gap: "var(--space-1)" }}>{names.map((n, i) => <li key={i}>{n}</li>)}</ol>
            {matches > 0 && <Text size="sm" tone="muted">{plural(matches, "já saiu noutra semana e traz", "já saíram noutras semanas e trazem")} as dietas dessa altura.</Text>}
          </div>
        )}
      </div>
    </Modal>
  );
}

function Preview({ sections, dishes, diets }: { sections: Section[]; dishes: Dish[]; diets: Diet[] }) {
  const visible = diets.filter((d) => d.active);
  return (
    <div className={css.stack}>
      {!dishes.length && <EmptyState size="sm" icon="utensils" title="Este menu ainda está vazio" description="Os pratos que juntares aparecem aqui como o cliente os vê." />}
      {sections.map((section) => {
        const own = dishes.filter((d) => d.categoryId === section.id && d.name.trim());
        return own.length > 0 && (
          <section key={section.id} className={css.tight}>
            <Text size="title" as="h3">{section.meals ? "Menu da semana" : section.name}</Text>
            <Text tone="muted">{section.prices.map((p) => `${p.label} ${p.cents === null ? "sem preço" : formatEuro(p.cents)}`.trim()).join(" · ")}</Text>
            <ol className={css.dishes}>
              {own.map((d) => {
                const suits = visible.filter((x) => d.diets.violates && !d.diets.violates.includes(x.key) && !d.diets.unreviewed.includes(x.key));
                return (
                  <li key={d.key}>
                    {d.name}{d.extraCents ? ` (+${formatEuro(d.extraCents)})` : ""}
                    <Text size="sm" tone="muted">{d.diets.violates === null ? "Alergéneos por confirmar" : suits.map((x) => x.name).join(" · ") || "Sem dietas compatíveis"}</Text>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
