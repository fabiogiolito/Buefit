"use client";

import { useEffect, useRef, useState, useTransition, type RefObject } from "react";
import { Banner, Button, Checkbox, confirm, EmptyState, Field, Input, Text, Textarea, toast } from "uizg";
import { suggestItems } from "@/lib/shopping";
import { EditDrawer, run, toastError, toastUndo } from "../components/save";
import { addItems, clearDone, editItem, reloadList, removeItem, setDone } from "./actions";
import styles from "./compras.module.css";

type Item = { id: number; text: string; done: boolean; doneBy: string | null };
type Moved = RefObject<{ done: boolean; index: number } | null>;

/* Nada aparece como gravado antes de o servidor responder: no supermercado a rede falha, e um item riscado tem de estar mesmo riscado. */
export function ShoppingList({ items, used }: { items: Item[]; used: string[] }) {
  const [message, setMessage] = useState("");
  const [offline, setOffline] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [clearing, startClearing] = useTransition();
  const toBuy = items.filter((item) => !item.done);
  const done = items.filter((item) => item.done);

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
  useEffect(() => {
    if (!moved.current) return;
    const { done, index } = moved.current;
    moved.current = null;
    if (document.activeElement !== document.body) return;
    const left = page.current!.querySelectorAll<HTMLElement>(`[data-done="${done}"] input`);
    (left[Math.min(index, left.length - 1)] ?? page.current!.querySelector("h2"))?.focus({ preventScroll: true });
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
      const undone = await run(() => addItems(item.text));
      if (!undone.ok) toastError(undone.error);
    });
  };

  const list = (rows: Item[], done: boolean) => (
    <ul className={styles.list} data-done={done}>
      {rows.map((item, index) => <Row key={item.id} item={item} index={index} moved={moved} onMessage={setMessage} onEdit={() => setEditing(item)} />)}
    </ul>
  );

  return (
    <div className={styles.page} ref={page}>
      <Text size="title" as="h1">Compras</Text>
      {offline && <Banner color="warning" title="Sem ligação" description="A lista pode estar desatualizada." />}
      <AddItems used={used} toBuy={toBuy} onMessage={setMessage} />
      <div className="visually-hidden" aria-live="polite">{message}</div>
      <section className={styles.section} aria-label="Por comprar">
        <div className={styles.header}><h2 tabIndex={-1}>Por comprar{toBuy.length > 0 && ` (${toBuy.length})`}</h2></div>
        {toBuy.length ? list(toBuy, false) : <EmptyState icon="shoppingBasket" title="Nada para comprar" description="Escreve em cima o que falta e carrega em Adicionar." />}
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
        <EditItem key={editing.id} item={editing} onClose={() => setEditing(null)}
          onRemove={() => remove(editing, (editing.done ? done : toBuy).findIndex((item) => item.id === editing.id))} />
      )}
    </div>
  );
}

/* Textarea para se poderem colar várias linhas. O campo esvazia-se logo; se falhar, o texto volta. */
function AddItems({ used, toBuy, onMessage }: { used: string[]; toBuy: Item[]; onMessage: (message: string) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const suggestions = suggestItems(text, used, toBuy.map((item) => item.text));

  const add = async (value: string) => {
    field.current?.focus();
    if (!value.trim()) return;
    setText("");
    setError("");
    setSaving((n) => n + 1);
    const result = await run(() => addItems(value));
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

function Row({ item, index, moved, onMessage, onEdit }: { item: Item; index: number; moved: Moved; onMessage: (message: string) => void; onEdit: () => void }) {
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
        description={pending ? "A gravar…" : item.doneBy ? `Riscado por ${item.doneBy}` : undefined} />
      <Button variant="ghost" icon="pencil" aria-label={`Editar ${item.text}`} onClick={onEdit} />
      {error && <p className={styles.error} role="alert">{error}</p>}
    </li>
  );
}

function EditItem({ item, onClose, onRemove }: { item: Item; onClose: () => void; onRemove: () => Promise<string | undefined> }) {
  const [text, setText] = useState(item.text);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const remove = async () => {
    setRemoving(true);
    setRemoveError((await onRemove()) ?? "");
    setRemoving(false);
  };
  return (
    <EditDrawer title="Editar item" dirty={text !== item.text} onClose={onClose} onSave={() => editItem(item.id, text, item.text)}>
      {(errors) => (
        <>
          <Field label="Texto" error={!!errors.text} hint={errors.text}><Input value={text} maxLength={200} onChange={(e) => setText(e.target.value)} /></Field>
          <div><Button color="danger" icon="trash" disabled={removing} onClick={remove}>{removing ? "A apagar…" : "Apagar item"}</Button></div>
          {removeError && <Banner color="danger" title={removeError} />}
        </>
      )}
    </EditDrawer>
  );
}
