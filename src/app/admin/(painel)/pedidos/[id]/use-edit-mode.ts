import { useEffect, useRef, useState } from "react";

/* Ver primeiro, editar depois. Ao entrar o foco vai para `start` e ao sair volta a `button`, o que abriu a edição. */
export function useEditMode<T extends HTMLElement>() {
  const [editing, setEditing] = useState(false);
  const start = useRef<T>(null);
  const button = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) (editing ? start : button).current?.focus();
    moved.current = false;
  }, [editing]);
  // O Next guarda a página escondida: ao voltar, abre outra vez em leitura.
  useEffect(() => () => setEditing(false), []);
  const change = (next: boolean) => { moved.current = true; setEditing(next); };
  return { editing, start, button, edit: () => change(true), close: () => change(false) };
}
