"use client";

import { useId, useRef, useState } from "react";
import { Button, Choice, Text } from "uizg";
import { resolveItem, type CartRef, type ShopData, type ShopPokeOption } from "@/lib/cart";
import { off, offParts, pokePrice, unitPrice } from "@/lib/pricing";
import { DietNote, fadedClass } from "./diet-filter";
import { flyToCart } from "./motion";
import { groupOf, type Add } from "./panels";
import { Price } from "./price";
import styles from "./encomendar.module.css";

export function PokePanel({ shop, active, add }: { shop: ShopData; active: string[]; add: Add }) {
  const { types, bases, ingredients, includedIngredients, extraIngredientCents } = shop.poke;
  const name = useId();
  const summary = useRef<HTMLDivElement>(null);
  const [typeId, setTypeId] = useState(types[0]?.id);
  const [baseId, setBaseId] = useState<number | null>(null);
  const [chosenIds, setChosenIds] = useState<number[]>([]);

  const category = shop.categories.find((c) => c.kind === "poke")!;
  const baseCents = unitPrice(groupOf(shop, category.id)!.tiers)!;
  const type = types.find((o) => o.id === typeId) ?? types[0];
  const base = bases.find((o) => o.id === baseId) ?? null;
  const chosen = chosenIds.flatMap((id) => ingredients.find((o) => o.id === id) ?? []); // por ordem de escolha, como na taça
  const extra = Math.max(0, chosen.length - includedIngredients);
  const ref: CartRef | null = base && chosen.length ? { kind: "poke", typeId: type.id, baseId: base.id, ingredientIds: chosen.map((o) => o.id) } : null;
  const priceCents = pokePrice(baseCents, { type, base: base ?? { extraCents: 0 }, ingredients: chosen }, shop.poke);
  /* As mesmas parcelas de customerDiscount(): cada escolha à parte e os adicionais todos juntos. */
  const percent = shop.discountPercent;
  const mineCents = offParts([baseCents, ...[type, ...(base ? [base] : []), ...chosen].map((o) => o.extraCents), extra * extraIngredientCents], percent);

  const option = (o: ShopPokeOption, props: { type: "radio" | "checkbox"; name?: string; checked: boolean; onChange: () => void }, trailing?: React.ReactNode) => (
    <Choice key={o.id} inline hideControl {...props} className={fadedClass(o.violates, active)}
      title={<>{o.name}<DietNote violates={o.violates} active={active} diets={shop.diets} /></>}
      trailing={trailing ?? (o.extraCents > 0 && <Price plus cents={o.extraCents} mine={off(o.extraCents, percent)} />)} />
  );

  return (
    <div className={styles.poke}>
      <div>
        <fieldset className={styles.card}>
          <legend>O teu poke</legend>
          <div className={styles.options}>{types.map((o) => option(o, { type: "radio", name: `${name}-tipo`, checked: o === type, onChange: () => setTypeId(o.id) }, <Price cents={baseCents + o.extraCents} mine={offParts([baseCents, o.extraCents], percent)} />))}</div>
        </fieldset>
        <fieldset className={styles.card}>
          <legend>Base <small>(escolhe 1)</small></legend>
          <div className={styles.options}>{bases.map((o) => option(o, { type: "radio", name: `${name}-base`, checked: o === base, onChange: () => setBaseId(o.id) }))}</div>
        </fieldset>
        <fieldset className={styles.card}>
          <legend>Ingredientes <small>({includedIngredients} incluídos, adicional <Price cents={extraIngredientCents} mine={off(extraIngredientCents, percent)} />)</small></legend>
          <div className={styles.options}>
            {ingredients.map((o) => option(o, { type: "checkbox", checked: chosen.includes(o), onChange: () => setChosenIds(chosen.includes(o) ? chosenIds.filter((id) => id !== o.id) : [...chosenIds, o.id]) }))}
          </div>
          <p className={styles.counter} aria-live="polite">
            <b>{chosen.length}/{includedIngredients}</b> ingredientes
            {extra > 0 && <> · <b>+{extra} {extra === 1 ? "adicional" : "adicionais"} (<Price cents={extra * extraIngredientCents} mine={off(extra * extraIngredientCents, percent)} />)</b></>}
          </p>
        </fieldset>
      </div>

      <div className={styles.summary} ref={summary}>
        <div className={styles.bowl} aria-hidden>
          <div className={styles.bowlFood} style={base?.color ? { backgroundColor: base.color } : undefined}>
            {chosen.map((o, i) => (
              <i key={o.id} style={{ background: o.color ?? "var(--color-border)", left: 8 + (i % 4) * 28 + (Math.floor(i / 4) % 2) * 12, top: 6 + Math.floor(i / 4) * 24 }} />
            ))}
          </div>
          <div className={styles.bowlDish} />
        </div>
        <h3>Poke de {type.name}</h3>
        <p>{(ref && resolveItem(ref, shop)?.description) ?? (base ? `Base: ${base.name}` : "Escolhe a base e os ingredientes…")}</p>
        <div className={styles.summaryRow}><Text as="span" size="sm">Total do poke</Text><b className={styles.price}><Price cents={priceCents} mine={mineCents} /></b></div>
        <Button size="lg" block disabled={!ref} onClick={() => {
          add(ref!);
          flyToCart(summary.current);
          setChosenIds([]);
        }}>Adicionar à encomenda</Button>
      </div>
    </div>
  );
}
