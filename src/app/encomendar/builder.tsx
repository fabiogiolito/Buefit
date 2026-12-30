"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Banner, Button, Choice, Segmented, Steps, Tooltip } from "uizg";
import { dietConflicts, resolveItem, SLOTS, type CartRef, type ShopData, type ShopIngredient } from "@/lib/cart";
import { off } from "@/lib/pricing";
import { DietFilter, DietNote, dietNames } from "./diet-filter";
import { Marmita } from "./marmita";
import { flyToCart, reducedMotion } from "./motion";
import { sizesOf, weight, type Add } from "./panels";
import { Price } from "./price";
import styles from "./encomendar.module.css";

const STEP_DELAY = 380; // a comida assenta antes de avançar
const SUMMARY = SLOTS;
const range = Array.from({ length: SLOTS }, (_, i) => i);
const random = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
/* ponytail: o género vem do fim do nome; se a equipa criar uma categoria que falhe, passa a campo no admin. */
const chooseText = (name: string) => `Escolhe ${/(a|base)$/i.test(name) ? "a tua" : "o teu"} ${name.toLowerCase()}`;
/* Etiqueta curta, para caber no compartimento: 'ACOMP.' */
const short = (name: string) => (name.length > 9 ? `${name.slice(0, 5)}.` : name).toUpperCase();

export function Builder({ shop, active, add }: { shop: ShopData; active: string[]; add: Add }) {
  const categories = shop.ingredientCategories;
  const initialCategories = range.map((i) => categories[Math.min(i, categories.length - 1)].id);
  const [picked, setPicked] = useState<(number | null)[]>(() => range.map(() => null));
  const [categoryIds, setCategoryIds] = useState(initialCategories);
  const [step, setStep] = useState(0);
  const sizes = sizesOf(shop, shop.categories.find((c) => c.kind === "propria"));
  const [sizeId, setSizeId] = useState(sizes[0].id);
  const name = useId();
  const wizard = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLParagraphElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const arrowKey = useRef(false);

  const stop = () => timers.current.splice(0).forEach(clearTimeout);
  useEffect(() => stop, []);
  const later = (run: () => void, delay: number) => timers.current.push(setTimeout(run, reducedMotion() ? 0 : delay));

  const categoryOf = (slot: number) => categories.find((c) => c.id === categoryIds[slot]) ?? categories[0];
  const ownerOf = (id: number | null) => categories.find((c) => c.ingredients.some((i) => i.id === id));
  const chosen = picked.map((id) => ownerOf(id)?.ingredients.find((i) => i.id === id) ?? null);
  const complete = chosen.every((i) => i !== null);
  const compatible = (list: ShopIngredient[]) => list.filter((i) => dietConflicts(i.violates, active)?.length === 0);
  /* Ao calhas nunca sai o que está desativado na lista: sem nada compatível na categoria, procura nas outras. */
  const randomFor = (slot: number) => {
    const others = (list: ShopIngredient[]) => compatible(list).filter((i) => i.id !== picked[slot]);
    const same = others(categoryOf(slot).ingredients);
    return random(same.length ? same : others(categories.flatMap((c) => c.ingredients)));
  };

  const goTo = (next: number) => {
    const focusInside = wizard.current?.contains(document.activeElement);
    setStep(next);
    requestAnimationFrame(() => {
      if (focusInside) heading.current?.focus({ preventScroll: true });
      const box = wizard.current;
      if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
      box?.querySelector("[data-scroll]")?.scrollTo({ top: 0 });
    });
  };
  const fill = (slot: number, id: number) => {
    setPicked((all) => all.map((old, i) => (i === slot ? id : old)));
    if (!reducedMotion()) scene.current?.animate([{ transform: "none" }, { transform: "translateY(7px)", offset: 0.45 }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" });
  };
  const empty = (slot: number) => setPicked((all) => all.map((old, i) => (i === slot ? null : old)));

  const pick = (id: number, advance: boolean) => {
    stop();
    fill(step, id);
    if (advance) later(() => goTo(step + 1), STEP_DELAY);
  };
  const swap = (slot: number) => {
    stop();
    const next = randomFor(slot);
    if (!next) return;
    fill(slot, next.id);
    if (step !== SUMMARY && chosen.every((i, s) => s === slot || i !== null)) later(() => goTo(SUMMARY), STEP_DELAY);
  };
  const surprise = () => {
    stop();
    range.forEach((slot) => {
      const next = randomFor(slot);
      later(() => {
        if (next) fill(slot, next.id);
        if (slot < SLOTS - 1) setStep(slot + 1);
      }, slot * STEP_DELAY);
    });
    later(() => goTo(SUMMARY), SLOTS * STEP_DELAY);
  };
  const reset = () => {
    stop();
    setPicked(range.map(() => null));
    setCategoryIds(initialCategories);
    goTo(0);
  };
  const back = () => {
    stop();
    empty(step - 1);
    goTo(step - 1);
  };

  const ref: CartRef | null = complete ? { kind: "propria", ingredientIds: chosen.map((i) => i!.id), sizeId } : null;
  const item = ref && resolveItem(ref, shop);
  const addToCart = () => {
    add(ref!);
    flyToCart(scene.current, { bare: true });
    if (!reducedMotion()) scene.current?.animate([{ transform: "translateX(-130%)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 700, delay: 420, fill: "backwards", easing: "cubic-bezier(.16,1,.3,1)" });
    reset();
  };

  const extra = (cents: number) => <Price plus cents={cents} mine={off(cents, shop.discountPercent)} />;
  const category = step < SUMMARY ? categoryOf(step) : null;
  const now = !category ? "Resumo · escolhe o tamanho" : category.id === initialCategories[step] ? chooseText(category.name) : `Compartimento ${step + 1}: ${category.name}`;
  const groups = category ? [...category.groups, { id: null, name: "Outros" }].map((g) => ({ ...g, items: category.ingredients.filter((i) => i.groupId === g.id) })).filter((g) => g.items.length) : [];

  return (
    <div className={styles.builder}>
      <div className={styles.stage}>
        <div className={styles.scene} ref={scene}>
          <Marmita step={step} onSlot={swap} slots={range.map((slot) => ({
            fill: chosen[slot], label: short(categoryOf(slot).name),
            name: chosen[slot] ? `Trocar ${ownerOf(picked[slot])!.name.toLowerCase()}: ${chosen[slot].name}` : `Escolher ao calhas: ${categoryOf(slot).name.toLowerCase()}`,
          }))} />
        </div>
      </div>

      <div className={styles.wizard} ref={wizard}>
        <div className={styles.wizardHead}>
          {step > 0 && <Button icon="arrowLeft" variant="ghost" aria-label="Voltar ao passo anterior" onClick={back} />}
          <div>
            <h2>Montar marmita</h2>
            <p ref={heading} tabIndex={-1}>{category && <span className="visually-hidden">Passo {step + 1} de {SLOTS}: </span>}{now}</p>
          </div>
          <span aria-hidden><Steps total={SLOTS + 1} current={step + 1} /></span>
        </div>
        <div className={styles.wizardTools}>
          <DietFilter diets={shop.diets} active={active} />
          <Tooltip content="Surpreende-me: escolhe tudo por ti"><Button size="sm" icon="dices" onClick={surprise}><span className={styles.surprise}>Surpreende-me</span></Button></Tooltip>
        </div>

        <div key={category ? step : "resumo"} className={styles.pane} data-scroll>
          {category ? (
            <>
              {categories.length > 1 && (
                <Segmented block size="sm" aria-label="Categoria deste compartimento" value={String(category.id)} items={categories.map((c) => ({ value: String(c.id), label: c.name }))}
                  onChange={(value) => {
                    stop();
                    setCategoryIds((all) => all.map((old, i) => (i === step ? Number(value) : old)));
                  }} />
              )}
              {/* As setas do teclado mudam de opção sem avançar; clicar, Espaço ou "Continuar" avançam. */}
              <div onKeyDownCapture={(e) => { arrowKey.current = e.key.startsWith("Arrow"); }} onPointerDownCapture={() => { arrowKey.current = false; }}>
                {groups.map((group) => (
                  <fieldset key={group.id ?? "outros"} className={styles.group}>
                    <legend className={groups.length === 1 && group.id === null ? "visually-hidden" : undefined}>{group.name}</legend>
                    {group.items.map((i) => (
                      <Choice key={i.id} type="radio" variant="plain" hideControl disabled={!!dietConflicts(i.violates, active)?.length} name={`${name}-${step}`} checked={picked[step] === i.id} onChange={() => {}} onClick={() => pick(i.id, !arrowKey.current)}
                        title={<>{i.code && <span className={styles.code}>{i.code}</span>}{i.name}<DietNote violates={i.violates} active={active} diets={shop.diets} /></>}
                        trailing={i.extraCents > 0 && extra(i.extraCents)} />
                    ))}
                  </fieldset>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className={styles.summary}>
                <h3>A tua marmita</h3>
                <ul>
                  {chosen.map((i, slot) => i && <li key={slot}>{i.code && <span className={styles.code}>{i.code}</span>}<span>{i.name}{i.extraCents > 0 && <> ({extra(i.extraCents)})</>}</span><small>{ownerOf(i.id)!.name}</small></li>)}
                </ul>
                <div className={styles.summaryRow}>
                  <Segmented aria-label="Tamanho" value={String(sizeId)} onChange={(value) => setSizeId(Number(value))} items={sizes.map((s) => ({ value: String(s.id), label: [s.code, weight(s)].filter(Boolean).join(" · ") }))} />
                  <b className={styles.price} aria-live="polite">{item && <Price cents={item.unitPriceCents} mine={item.unitPriceCents - item.customerDiscountCents} />}</b>
                </div>
              </div>
              {chosen.map((i, slot) => {
                const conflicts = i && dietConflicts(i.violates, active);
                if (!i || conflicts?.length === 0) return null;
                return <Banner key={slot} color="warning" title={i.name} description={conflicts ? `Não é compatível com: ${dietNames(conflicts, shop.diets)}.` : "Sem informação de alergéneos."} />;
              })}
            </>
          )}
        </div>

        <div className={styles.wizardFoot}>
          {step === SUMMARY ? <Button variant="fill" color="primary" size="lg" block disabled={!item} onClick={addToCart}>Adicionar à encomenda</Button>
            : chosen[step] ? <Button variant="fill" color="primary" size="lg" block onClick={() => { stop(); goTo(step + 1); }}>Continuar</Button>
              : <p>Uma escolha por compartimento. Podes trocar a categoria em cada passo.</p>}
          {(step > 0 || chosen.some(Boolean)) && <Button variant="ghost" onClick={reset}>Limpar</Button>}
        </div>
      </div>
      <div className={styles.buildBar} aria-hidden>{step === SUMMARY ? "Marmita completa. Escolhe o tamanho." : `Passo ${step + 1} de ${SLOTS} · ${category!.name}`}</div>
    </div>
  );
}
