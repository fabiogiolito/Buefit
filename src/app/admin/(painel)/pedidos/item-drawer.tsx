"use client";

import { useRef, useState, useTransition } from "react";
import { Button, Choice, Drawer, EmptyState, Field, Input, NumberInput, Select, Text } from "uizg";
import { MAX_QUANTITY } from "@/lib/orders";
import { formatEuro } from "@/lib/format";
import type { CartRef } from "@/lib/cart";
import type { MenuItem } from "@/lib/orders";
import { unitPrice } from "@/lib/pricing";
import { menuItems } from "./actions";
import { attempt } from "../attempt";
import type { FormOptions } from "./options";
import styles from "./pedidos.module.css";

export type NewLine = { ref: CartRef; quantity: number; kind: CartRef["kind"]; name: string; description: string | null; categoryName: string; sizeName: string | null; unitPriceCents: number };
type Option = { id: number; name: string; extraCents: number; group?: string };

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const LONG_LIST = 8;

/* Lista de escolhas, com pesquisa quando é longa. */
function Picker({ label, options, selected, onPick }: { label: string; options: Option[]; selected: number[]; onPick: (id: number) => void }) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const found = options.filter((o) => plain(`${o.name} ${o.group ?? ""}`).includes(plain(query.trim())));
  return (
    <div className={styles.picker}>
      {options.length > LONG_LIST && (
        <Input ref={search} type="search" icon="search" aria-label={`Procurar: ${label}`} placeholder="Procurar" value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      <div className={styles.options} role="group" aria-label={label}>
        {[...Map.groupBy(found, (o) => o.group ?? "")].map(([group, list]) => (
          <div key={group}>
            {group && <h4>{group}</h4>}
            {list.map((o) => (
              <button key={o.id} type="button" className={styles.option} aria-pressed={selected.includes(o.id)} onClick={() => onPick(o.id)}>
                <span>{o.name}</span><span>{o.extraCents > 0 && `+${formatEuro(o.extraCents)}`}</span>
              </button>
            ))}
          </div>
        ))}
        {!found.length && <EmptyState size="sm" icon="search" title={`Nada corresponde a “${query.trim()}”`} description="Tenta outra parte do nome." actions={<Button onClick={() => { setQuery(""); search.current?.focus(); }}>Limpar pesquisa</Button>} />}
      </div>
    </div>
  );
}

function Chips({ legend, name, options, value, onChange }: { legend: string; name: string; options: { id: number; label: string }[]; value: number | null; onChange: (id: number) => void }) {
  return (
    <fieldset className={styles.group}>
      <legend>{legend}</legend>
      <div className={styles.chips}>
        {options.map((o) => <Choice key={o.id} type="radio" inline hideControl name={name} title={o.label} checked={value === o.id} onChange={() => onChange(o.id)} />)}
      </div>
    </fieldset>
  );
}

const withExtra = (o: Option) => (o.extraCents ? `${o.name} +${formatEuro(o.extraCents)}` : o.name);

export function ItemDrawer({ open, onClose, options, onAdd }: { open: boolean; onClose: () => void; options: FormOptions; onAdd: (line: NewLine) => void }) {
  const { categories, ingredientCategories, poke } = options;
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? 0);
  const [menuId, setMenuId] = useState(options.firstMenu?.id ?? 0);
  const [weekItems, setWeekItems] = useState<MenuItem[]>(options.firstMenu?.items ?? []);
  const [loading, startLoading] = useTransition();
  const [sizeId, setSizeId] = useState<number | null>(null);
  const [itemId, setItemId] = useState<number | null>(null);
  const [slots, setSlots] = useState<(number | null)[]>(ingredientCategories.map(() => null));
  const [slot, setSlot] = useState(0); // compartimento aberto
  const [typeId, setTypeId] = useState<number | null>(null);
  const [baseId, setBaseId] = useState<number | null>(null);
  const [toppings, setToppings] = useState<number[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState("");

  const category = categories.find((c) => c.id === categoryId);
  if (!category) return null;
  const { kind } = category;
  const groups = options.priceGroups.filter((g) => g.categoryId === category.id);
  const sizes = options.sizes.filter((s) => groups.some((g) => g.sizeId === s.id));
  const size = sizes.find((s) => s.id === sizeId) ?? sizes[0];
  const base = unitPrice(groups.find((g) => g.sizeId === (size?.id ?? null))?.tiers ?? []) ?? 0;
  const list: Option[] = category.weekly || kind === "semanal" ? weekItems.filter((i) => i.categoryId === category.id) : category.products;
  const allIngredients = ingredientCategories.flatMap((c) => c.ingredients);

  /* O que está escolhido, ou null enquanto faltar alguma coisa. O preço é só para mostrar: conta o do servidor. */
  function selection(): Omit<NewLine, "quantity"> | null {
    const common = { kind, categoryName: category!.name, sizeName: size?.code ?? null, description: null };
    if (kind === "propria") {
      const picked = slots.map((id) => allIngredients.find((i) => i.id === id));
      if (!size || !picked.every((i) => i !== undefined)) return null;
      return {
        ...common, ref: { kind, sizeId: size.id, ingredientIds: picked.map((i) => i.id) }, name: "Marmita personalizada",
        description: picked.map((i) => i.name).join(" + "), unitPriceCents: base + picked.reduce((sum, i) => sum + i.extraCents, 0),
      };
    }
    if (kind === "poke") {
      const type = poke.types.find((o) => o.id === typeId), pokeBase = poke.bases.find((o) => o.id === baseId);
      const picked = poke.ingredients.filter((o) => toppings.includes(o.id));
      if (!type || !pokeBase || !picked.length) return null;
      const extra = Math.max(0, picked.length - poke.rules.includedIngredients) * poke.rules.extraIngredientCents;
      return {
        ...common, ref: { kind, typeId: type.id, baseId: pokeBase.id, ingredientIds: picked.map((o) => o.id) }, name: `Poke de ${type.name}`,
        description: `Base: ${pokeBase.name} · ${picked.map((o) => o.name).join(", ")}`,
        unitPriceCents: base + extra + [type, pokeBase, ...picked].reduce((sum, o) => sum + o.extraCents, 0),
      };
    }
    const item = list.find((i) => i.id === itemId);
    if (!item) return null;
    const ref: CartRef | null = kind === "semanal" ? (size ? { kind, itemId: item.id, sizeId: size.id } : null)
      : category!.weekly ? { kind: "simples", itemId: item.id } : { kind: "simples", productId: item.id };
    return ref && { ...common, ref, name: item.name, unitPriceCents: base + item.extraCents };
  }
  const chosen = selection();

  const reset = () => {
    setItemId(null);
    setSlots(ingredientCategories.map(() => null));
    setSlot(0);
    setTypeId(null);
    setBaseId(null);
    setToppings([]);
    setQuantity(1);
  };
  const add = () => {
    if (!chosen) return;
    onAdd({ ...chosen, quantity });
    setAdded(`Adicionado: ${quantity}× ${chosen.kind === "propria" ? chosen.description : chosen.name}`);
    reset();
  };
  const changeWeek = (id: number) => startLoading(async () => {
    const items = await attempt(() => menuItems(id));
    if (!items) return;
    setMenuId(id);
    setWeekItems(items);
    setItemId(null);
  });

  const close = () => { setAdded(""); onClose(); };

  return (
    <Drawer
      open={open}
      onClose={close}
      hideClose
      size="lg"
      title="Adicionar item"
      footer={
        <div className={styles.addBar}>
          <Quantity value={quantity} onChange={setQuantity} label="Quantidade" />
          <Button onClick={close}>Fechar</Button>
          <Button variant="fill" color="primary" icon="plus" disabled={!chosen} onClick={add} style={{ flexGrow: 1 }}>
            {chosen ? `Adicionar · ${formatEuro(chosen.unitPriceCents * quantity)}` : "Adicionar"}
          </Button>
          <Text size="sm" role="status" style={{ width: "100%" }}>{added || (chosen ? "" : "Completa a escolha para adicionar.")}</Text>
        </div>
      }
    >
      <div className={styles.drawer}>
        <Chips legend="Categoria" name="categoria" options={categories.map((c) => ({ id: c.id, label: c.name }))} value={category.id} onChange={(id) => { setCategoryId(id); reset(); }} />
        {(category.weekly || kind === "semanal") && (
          <Field label="Semana">
            <Select value={menuId} disabled={loading} onChange={(e) => changeWeek(Number(e.target.value))}
              options={options.menus.map((m) => ({ value: String(m.id), label: `Semana ${m.week} de ${m.year}${m.live ? " (no site)" : ""}` }))} />
          </Field>
        )}
        {sizes.length > 0 && <Chips legend="Tamanho" name="tamanho" options={sizes.map((s) => ({ id: s.id, label: s.weightGrams ? `${s.code} · ${s.weightGrams} g` : s.code }))} value={size?.id ?? null} onChange={setSizeId} />}

        {kind === "propria" && slots.map((id, i) => {
          const own = ingredientCategories[i];
          const picked = allIngredients.find((x) => x.id === id);
          /* A categoria do compartimento primeiro, mas qualquer mistura é possível (dupla proteína, por exemplo). */
          const choices = [own, ...ingredientCategories.filter((c) => c !== own)]
            .flatMap((c) => c.ingredients.map((x) => ({ ...x, group: x.group ? `${c.name} · ${x.group}` : c.name })));
          return (
            <fieldset key={own.id} className={styles.group}>
              <legend>{i + 1}. {own.name}</legend>
              {slot === i
                ? <Picker label={own.name} options={choices} selected={id ? [id] : []} onPick={(choice) => {
                    const next = slots.map((s, j) => (j === i ? choice : s));
                    setSlots(next);
                    setSlot(next.indexOf(null)); // o primeiro por escolher; -1 fecha todos
                  }} />
                : <div className={styles.chosen}><Text>{picked ? withExtra(picked) : "Por escolher"}</Text><Button size="sm" onClick={() => setSlot(i)}>{picked ? "Mudar" : "Escolher"}<span className="visually-hidden"> {own.name}</span></Button></div>}
            </fieldset>
          );
        })}

        {kind === "poke" && (
          <>
            <Chips legend="Tipo" name="tipo" options={poke.types.map((o) => ({ id: o.id, label: withExtra(o) }))} value={typeId} onChange={setTypeId} />
            <Chips legend="Base" name="base" options={poke.bases.map((o) => ({ id: o.id, label: withExtra(o) }))} value={baseId} onChange={setBaseId} />
            <fieldset className={styles.group}>
              <legend>Ingredientes</legend>
              <Text size="sm" tone="muted" role="status">
                {toppings.length} escolhidos. {poke.rules.includedIngredients} incluídos, cada adicional {formatEuro(poke.rules.extraIngredientCents)}.
              </Text>
              <Picker label="Ingredientes" options={poke.ingredients} selected={toppings}
                onPick={(id) => setToppings(toppings.includes(id) ? toppings.filter((t) => t !== id) : [...toppings, id])} />
            </fieldset>
          </>
        )}

        {(kind === "semanal" || kind === "simples") && (
          list.length
            ? <Picker key={`${category.id}-${menuId}`} label={category.name} options={list} selected={itemId ? [itemId] : []} onPick={setItemId} />
            : category.weekly || kind === "semanal"
              ? <EmptyState size="sm" icon="utensils" title="Esta semana não tem nada nesta categoria" description={options.menus.length > 1 ? "Escolhe outra semana em cima." : "Aparece aqui o que estiver nos menus publicados."} />
              : <EmptyState size="sm" icon="salad" title="Ainda não há produtos nesta categoria" description="Os produtos criam-se no Catálogo." />
        )}
      </div>
    </Drawer>
  );
}

/* O NumberInput do uizg tem os botões com nome em inglês e fora do teclado; estes são os nossos. */
export function Quantity({ value, onChange, label }: { value: number; onChange: (value: number) => void; label: string }) {
  return (
    <div className={styles.stepper} role="group" aria-label={label}>
      <Button icon="minus" aria-label={`Menos um: ${label}`} disabled={value <= 1} onClick={() => onChange(value - 1)} />
      <NumberInput hideStepper aria-label={label} min={1} max={MAX_QUANTITY} value={value} onValueChange={(v) => v && onChange(v)} />
      <Button icon="plus" aria-label={`Mais um: ${label}`} disabled={value >= MAX_QUANTITY} onClick={() => onChange(value + 1)} />
    </div>
  );
}
