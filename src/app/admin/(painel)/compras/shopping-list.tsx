"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type RefObject } from "react";
import { Banner, Button, Checkbox, confirm, EmptyState, Field, Input, Segmented, Select, Text, Textarea, toast } from "uizg";
import { shortDay } from "@/lib/dates";
import type { DeliverySummary } from "@/lib/delivery";
import type { Production } from "@/lib/kitchen";
import { suggestItems } from "@/lib/shopping";
import { DeliveryPicker } from "../components/delivery-picker";
import { EditDrawer, run, toastError, toastUndo } from "../components/save";
import { addItems, clearDone, editItem, reloadList, removeItem, setDone } from "./actions";
import styles from "./compras.module.css";
import { ProductionSection } from "./production";

type Item = { id: number; text: string; deliveryDate: string | null; done: boolean; doneBy: string | null };
type Moved = RefObject<{ done: boolean; index: number } | null>;

/* Nada aparece como gravado antes de o servidor responder: no supermercado a rede falha, e um item riscado tem de estar mesmo riscado. */
export function ShoppingList({ items, used, deliveries, date, today, production, sizes }: {
  items: Item[]; used: string[]; deliveries: DeliverySummary[]; today: string;
  date: string | null; // null = "Tudo"
  production: Production | null; // null: sem pedidos, ou em "Tudo"
  sizes: string[];
}) {
  const [message, setMessage] = useState("");
  const [offline, setOffline] = useState(false);
  const [editing, setEditing] = useState<{ item: Item; index: number } | null>(null);
  const [clearing, startClearing] = useTransition();
  const visible = items.filter((item) => !date || !item.deliveryDate || item.deliveryDate === date);
  const mine = visible.filter((item) => !item.done && item.deliveryDate === date);
  const groups = date ? [{ title: shortDay(date, today), rows: mine }, { title: "Sem dia", rows: visible.filter((item) => !item.done && !item.deliveryDate) }].filter((g) => g.rows.length) : [];
  const toBuy = date ? groups.flatMap((g) => g.rows) : visible.filter((item) => !item.done);
  const done = visible.filter((item) => item.done);
  const past = date ? items.filter((item) => !item.done && item.deliveryDate && item.deliveryDate < today && item.deliveryDate !== date).length : 0;

  /* Ao abrir, ao voltar à página e quando a rede volta, mostra o que os outros mudaram. */
  useEffect(() => {
    const reload = async () => {
      if (document.visibilityState === "visible") setOffline(!(await run(reloadList)).ok);
    };
    reload();
    document.addEventListener("visibilitychange", reload);
    window.addEventListener("online", reload);
    return () => {
      document.removeEventListener("visibilitychange", reload);
      window.removeEventListener("online", reload);
    };
  }, []);

  /* Um item que muda de lista leva o foco com ele e perde-o: passa para o que ficou no seu lugar. */
  const page = useRef<HTMLDivElement>(null);
  const moved: Moved = useRef(null);
  const refocus = (done: boolean, index: number) => {
    if (document.activeElement !== document.body) return;
    const left = page.current!.querySelectorAll<HTMLElement>(`[data-done="${done}"] input`);
    (left[Math.min(index, left.length - 1)] ?? page.current!.querySelector<HTMLElement>("h2[tabindex]"))?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!moved.current) return;
    const { done, index } = moved.current;
    moved.current = null;
    refocus(done, index);
  }, [items]);

  const clear = async () => {
    const title = done.length === 1 ? "Limpar 1 item comprado?" : `Limpar ${done.length} itens comprados?`;
    if (!(await confirm({ title, description: "Saem da lista. Ao escrever, continuam a aparecer como sugestão.", confirmLabel: "Limpar", cancelLabel: "Cancelar", danger: true }))) return;
    startClearing(async () => {
      moved.current = { done: true, index: 0 };
      const result = await run(() => clearDone(done.map((item) => item.id)));
      if (result.ok) setMessage("Comprados limpos.");
      else toastError(result.error);
    });
  };
  const remove = async (item: Item, index: number) => {
    moved.current = { done: item.done, index };
    const result = await run(() => removeItem(item.id));
    if (!result.ok) return result.error; // mostra-se na gaveta, que tapa os toasts
    setEditing(null);
    if (item.done) toast({ title: `Apagado: ${item.text}` });
    else toastUndo(`Apagado: ${item.text}`, async () => {
      const undone = await run(() => addItems(item.text, item.deliveryDate));
      if (!undone.ok) toastError(undone.error);
    });
  };

  const addProduct = async (name: string) => {
    const result = await run(() => addItems(name, date));
    if (result.ok) setMessage(`Acrescentado: ${name}`);
    else toastError(result.error);
  };
  const indexOf = (item: Item) => (item.done ? done : toBuy).findIndex((other) => other.id === item.id);

  const list = (rows: Item[], done: boolean) => (
    <ul className={styles.list} data-done={done}>
      {rows.map((item) => <Row key={item.id} item={item} index={indexOf(item)} day={!date && item.deliveryDate ? shortDay(item.deliveryDate, today) : null} moved={moved} onMessage={setMessage} onEdit={() => setEditing({ item, index: indexOf(item) })} />)}
    </ul>
  );

  return (
    <div className={styles.page} ref={page}>
      <Text size="title" as="h1">Compras</Text>
      {offline && <Banner color="warning" title="Sem ligação" description="A lista pode estar desatualizada." />}
      <DeliveryPicker all deliveries={deliveries} date={date} today={today} href={(day) => `/admin/compras?dia=${day ?? "tudo"}`} />
      <AddItems used={used} toBuy={toBuy} date={date} today={today} onMessage={setMessage} />
      <div className="visually-hidden" aria-live="polite">{message}</div>
      {production && <ProductionSection key={date} production={production} sizes={sizes} listed={mine.map((item) => item.text)} defaultOpen={!items.some((item) => item.deliveryDate === date)} onAdd={addProduct} />}
      {past > 0 && <div><Link className={styles.past} href="/admin/compras?dia=tudo">{past === 1 ? "1 item por comprar de entregas anteriores" : `${past} itens por comprar de entregas anteriores`}</Link></div>}
      <section className={styles.section} aria-label="Por comprar">
        <div className={styles.header}><h2 tabIndex={-1}>Por comprar{toBuy.length > 0 && ` (${toBuy.length})`}</h2></div>
        {groups.map((group) => <div key={group.title} className={styles.group}><h3>{group.title}</h3>{list(group.rows, false)}</div>)}
        {toBuy.length ? !date && list(toBuy, false) : <EmptyState icon="shoppingBasket" title="Nada para comprar" description="Escreve em cima o que falta e carrega em Adicionar." />}
      </section>
      {done.length > 0 && (
        <section className={styles.section} aria-label="Comprados">
          <div className={styles.header}>
            <h2>Comprados ({done.length})</h2>
            <Button variant="ghost" aria-disabled={clearing} onClick={() => clearing || clear()}>{clearing ? "A limpar…" : "Limpar comprados"}</Button>
          </div>
          {list(done, true)}
        </section>
      )}
      {editing && (
        <EditItem key={editing.item.id} item={editing.item} deliveries={deliveries} today={today}
          onClose={() => {
            setEditing(null);
            requestAnimationFrame(() => refocus(editing.item.done, editing.index)); // o item pode ter ido para outra entrega
          }}
          onRemove={() => remove(editing.item, editing.index)} />
      )}
    </div>
  );
}

/* Textarea para se poderem colar várias linhas. O campo esvazia-se logo; se falhar, o texto volta. */
function AddItems({ used, toBuy, date, today, onMessage }: { used: string[]; toBuy: Item[]; date: string | null; today: string; onMessage: (message: string) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(0);
  const [undated, setUndated] = useState<string | null>(null); // a entrega em que se escolheu "Sem dia"; noutra volta a contar o dia
  const day = undated === date ? null : date;
  const field = useRef<HTMLTextAreaElement>(null);
  const suggestions = suggestItems(text, used, toBuy.map((item) => item.text));

  const add = async (value: string) => {
    field.current?.focus();
    if (!value.trim()) return;
    setText("");
    setError("");
    setSaving((n) => n + 1);
    const result = await run(() => addItems(value, day));
    setSaving((n) => n - 1);
    if (result.ok) return onMessage(`Acrescentado: ${value}`);
    setText((current) => [value, current].filter((part) => part.trim()).join("\n"));
    setError(result.error);
  };

  return (
    <form className={styles.section} onSubmit={(e) => { e.preventDefault(); add(text); }}>
      <Field label="O que falta" error={!!error} hint={error || undefined}>
        <div className={styles.add}>
          <Textarea ref={field} rows={1} minHeight={0} value={text} onValueChange={setText} placeholder="Frango 5 kg" autoComplete="off" enterKeyHint="done"
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              add(text);
            }} />
          <Button type="submit" variant="fill" color="primary">Adicionar</Button>
        </div>
      </Field>
      {date && <Segmented aria-label="Para que entrega" value={day ? "dia" : "sem"} onChange={(value) => setUndated(value === "sem" ? date : null)}
        items={[{ value: "dia", label: shortDay(date, today) }, { value: "sem", label: "Sem dia" }]} />}
      {error && <div className="visually-hidden" role="alert">{error}</div>}
      {saving > 0 && <Text size="sm" tone="muted" role="status">A gravar…</Text>}
      {suggestions.length > 0 && (
        <div className={styles.suggestions} role="group" aria-label="Já usados">
          {suggestions.map((suggestion) => <Button key={suggestion} icon="plus" onClick={() => add(suggestion)}>{suggestion}</Button>)}
        </div>
      )}
    </form>
  );
}

function Row({ item, index, day, moved, onMessage, onEdit }: { item: Item; index: number; day: string | null; moved: Moved; onMessage: (message: string) => void; onEdit: () => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const toggle = () => {
    if (pending) return;
    setError("");
    startTransition(async () => {
      const result = await run(() => setDone(item.id, !item.done));
      if (!result.ok) return setError(result.error);
      moved.current = { done: item.done, index };
      onMessage(item.done ? `De volta à lista: ${item.text}` : `Comprado: ${item.text}`);
    });
  };
  return (
    <li className={`${styles.item} ${item.done ? styles.done : ""}`} aria-busy={pending}>
      <Checkbox className={styles.check} checked={item.done} onChange={toggle} label={<span className={styles.text}>{item.text}</span>}
        description={pending ? "A gravar…" : [day, item.doneBy && `Riscado por ${item.doneBy}`].filter(Boolean).join(" · ") || undefined} />
      <Button variant="ghost" icon="pencil" aria-label={`Editar ${item.text}`} onClick={onEdit} />
      {error && <p className={styles.error} role="alert">{error}</p>}
    </li>
  );
}

function EditItem({ item, deliveries, today, onClose, onRemove }: { item: Item; deliveries: DeliverySummary[]; today: string; onClose: () => void; onRemove: () => Promise<string | undefined> }) {
  const [text, setText] = useState(item.text);
  const [day, setDay] = useState(item.deliveryDate);
  const days = [...new Set([...deliveries.map((d) => d.date), ...(item.deliveryDate ? [item.deliveryDate] : [])])].sort();
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const remove = async () => {
    setRemoving(true);
    setRemoveError((await onRemove()) ?? "");
    setRemoving(false);
  };
  return (
    <EditDrawer title="Editar item" dirty={text !== item.text || day !== item.deliveryDate} onClose={onClose}
      onSave={() => editItem(item.id, { text, deliveryDate: day }, { text: item.text, deliveryDate: item.deliveryDate })}>
      {(errors) => (
        <>
          <Field label="Texto" error={!!errors.text} hint={errors.text}><Input value={text} maxLength={200} onChange={(e) => setText(e.target.value)} /></Field>
          <Field label="Entrega"><Select block value={day ?? ""} onChange={(e) => setDay(e.target.value || null)} options={[{ value: "", label: "Sem dia" }, ...days.map((d) => ({ value: d, label: shortDay(d, today) }))]} /></Field>
          <div><Button color="danger" icon="trash" disabled={removing} onClick={remove}>{removing ? "A apagar…" : "Apagar item"}</Button></div>
          {removeError && <Banner color="danger" title={removeError} />}
        </>
      )}
    </EditDrawer>
  );
}
