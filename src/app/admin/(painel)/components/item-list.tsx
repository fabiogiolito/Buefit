"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Collapsible, Dropdown, ListItem, SortableList, Switch } from "uizg";
import { reorderItems, setItemState, type ItemState, type ListName } from "./actions";
import css from "./admin.module.css";
import { run, toastError, toastUndo } from "./save";

export type Item = { id: string; name: string; state: ItemState; detail?: ReactNode; leading?: ReactNode };

const messages: Record<ItemState, string> = { ativo: "ativo no site", escondido: "escondido do site", arquivado: "arquivado" };

type Props = {
  list: ListName;
  items: Item[];
  label: string;
  onEdit?: (id: string) => void;
  /* false quando a lista está filtrada: a ordem só faz sentido com tudo à vista. */
  sortable?: boolean;
  /* false nas listas sem estado (grupos). */
  states?: boolean;
  /* Pergunta antes de mudar o estado; false cancela. */
  confirmState?: (item: Item, state: ItemState) => Promise<boolean>;
  /* Estado depois de restaurar. */
  restoreTo?: ItemState;
  grid?: boolean;
};

/* Lista do admin: arrastar pela pega, Alt+↑/↓, ligar/esconder e um menu com o resto. Grava logo, com Anular. */
export function ItemList({ list, items, label, onEdit, sortable = true, states = true, confirmState, restoreTo = "ativo", grid }: Props) {
  const [order, setOrder] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; before: string[]; save: () => void } | null>(null);
  const rank = (id: string) => { const i = order?.indexOf(id) ?? -1; return i < 0 ? Infinity : i; };
  const sorted = order ? items.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item.id) - rank(b.item.id) || a.i - b.i).map((x) => x.item) : items;
  const ids = sorted.map((item) => item.id);

  // Sair da página antes dos 600 ms grava na mesma.
  useEffect(() => () => pending.current?.save(), []);

  const saveOrder = async (next: string[], before: string[]) => {
    const result = await run(() => reorderItems(list, next));
    if (result.ok) return toastUndo("Ordem gravada.", () => { setOrder(before); saveOrder(before, next); });
    setOrder(before);
    toastError(result.error);
  };
  /* onReorder dispara a cada passo do arrasto: o ecrã muda logo, a gravação espera pela última mudança. */
  const reorder = (next: string[]) => {
    const before = pending.current?.before ?? ids;
    clearTimeout(pending.current?.timer);
    setOrder(next);
    const save = () => {
      clearTimeout(pending.current?.timer);
      pending.current = null;
      if (next.join() !== before.join()) saveOrder(next, before);
    };
    pending.current = { timer: setTimeout(save, 600), before, save };
  };
  const move = (id: string, by: number) => {
    const next = [...ids];
    const from = next.indexOf(id);
    next.splice(from + by, 0, ...next.splice(from, 1));
    reorder(next);
  };

  const change = async (item: Item, state: ItemState, undo?: boolean) => {
    if (busy || (!undo && confirmState && !(await confirmState(item, state)))) return;
    setBusy(item.id);
    const result = await run(() => setItemState(list, item.id, state));
    setBusy(null);
    if (!result.ok) return toastError(result.error);
    toastUndo(`${item.name}: ${messages[state]}.`, () => change({ ...item, state }, item.state, true));
  };

  const row = (item: Item, handle: ReactNode, index: number) => (
    <div className={`${css.item} ${item.state === "ativo" ? "" : css.off}`}>
      {handle}
      {item.leading}
      <div className={css.itemText}>
        {onEdit
          ? <button type="button" className={css.itemName} aria-label={`Editar ${item.name}`} onClick={() => onEdit(item.id)}>{item.name}</button>
          : <span className={css.itemName}>{item.name}</span>}
        {item.detail}
      </div>
      {states && item.state === "arquivado" ? (
        <Button size="sm" disabled={busy === item.id} onClick={() => change(item, restoreTo)} aria-label={`Restaurar ${item.name}`}>Restaurar</Button>
      ) : (
        <>
          {states && <Switch size="sm" aria-label={`${item.name} ativo no site`} checked={item.state === "ativo"} disabled={busy === item.id}
            onChange={(e) => change(item, e.target.checked ? "ativo" : "escondido")} />}
          <Dropdown icon="more" hideChevron variant="ghost" size="sm" align="right" triggerLabel={`Mais opções de ${item.name}`}>
            {onEdit && <ListItem icon="edit" label="Editar" onClick={() => onEdit(item.id)} />}
            {sortable && <ListItem icon="arrowUp" label="Mover para cima" disabled={index === 0} onClick={() => move(item.id, -1)} />}
            {sortable && <ListItem icon="arrowDown" label="Mover para baixo" disabled={index === items.length - 1} onClick={() => move(item.id, 1)} />}
            {states && (item.state === "ativo"
              ? <ListItem icon="eyeOff" label="Esconder" onClick={() => change(item, "escondido")} />
              : <ListItem icon="eye" label="Mostrar no site" onClick={() => change(item, "ativo")} />)}
            {states && <ListItem icon="archive" label="Arquivar" onClick={() => change(item, "arquivado")} />}
          </Dropdown>
        </>
      )}
    </div>
  );

  if (!sortable || items.length < 2)
    return <ul aria-label={label} className={css.tight} style={{ listStyle: "none", margin: 0, padding: 0 }}>{sorted.map((item, i) => <li key={item.id}>{row(item, null, i)}</li>)}</ul>;
  return (
    <SortableList aria-label={label} handle className={grid ? css.grid : undefined} items={sorted} getId={(item) => item.id} getLabel={(item) => item.name}
      onReorder={(next) => reorder(next.map((item) => item.id))}
      renderItem={(item, { handleProps }) => row(item, <Button {...handleProps} aria-label={`Reordenar ${item.name}: arrasta ou usa Alt e as setas`} />, ids.indexOf(item.id))} />
  );
}

/* A mesma lista com os arquivados recolhidos por baixo. `empty` é o EmptyState de quando não há nenhum em uso. */
export function ItemListWithArchive({ items, empty, ...props }: Props & { empty: ReactNode }) {
  const current = items.filter((item) => item.state !== "arquivado");
  const archived = items.filter((item) => item.state === "arquivado");
  return (
    <div className={css.stack}>
      {current.length ? <ItemList {...props} items={current} /> : empty}
      {archived.length > 0 && (
        <Collapsible title={`Arquivados (${archived.length})`}>
          <ItemList {...props} label={`${props.label}, arquivados`} items={archived} sortable={false} />
        </Collapsible>
      )}
    </div>
  );
}
