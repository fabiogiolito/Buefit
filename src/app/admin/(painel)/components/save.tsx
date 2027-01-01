"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Banner, Button, confirm, Drawer, toast } from "uizg";
import { unstable_rethrow } from "next/navigation";
import type { Result } from "@/server/admin";
import css from "./admin.module.css";

/* Chama uma server action. Se a ligação falhar, devolve um erro normal e o que foi escrito fica no ecrã. */
export async function run<T>(work: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await work();
  } catch (error) {
    unstable_rethrow(error); // sessão terminada: segue para a página de entrada
    return { ok: false, error: "Não foi possível gravar. Verifica a ligação e tenta outra vez." };
  }
}

export const toastError = (title: string) => toast({ title, color: "danger", duration: 8000 });
export const toastUndo = (title: string, undo: () => void) =>
  toast({ title, duration: 8000, actions: (dismiss) => <Button size="sm" onClick={() => { dismiss(); undo(); }}>Anular</Button> });

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/* Rascunho local sobre o que está gravado. Enquanto houver alterações, ignora o que chega do servidor:
   se outra pessoa gravou entretanto, a versão antiga segue na gravação e o servidor recusa. */
export function useDraft<T>(server: T, version: string) {
  const [state, setState] = useState({ base: server, draft: server, version });
  const dirty = !same(state.base, state.draft);
  if (!dirty && state.version !== version) setState({ base: server, draft: server, version });
  return {
    draft: state.draft,
    base: state.base,
    version: state.version,
    dirty,
    setDraft: (change: T | ((draft: T) => T)) => setState((s) => ({ ...s, draft: typeof change === "function" ? (change as (draft: T) => T)(s.draft) : change })),
    discard: () => setState((s) => ({ ...s, draft: s.base })),
    /* Depois de gravar: a versão nova chega a seguir, com os dados do servidor. */
    saved: () => setState((s) => ({ ...s, base: s.draft })),
    /* Gravou-se só uma parte: o resto continua por gravar, já sobre a versão nova. */
    savedPart: (part: Partial<T>, newVersion: string) => setState((s) => ({ ...s, base: { ...s.base, ...part }, version: newVersion })),
  };
}

const leaveQuestion = {
  title: "Sair sem gravar?", description: "As alterações que fizeste vão perder-se.",
  confirmLabel: "Sair sem gravar", cancelLabel: "Continuar a editar", danger: true,
};

/* Numa página com vários grupos por gravar, a pergunta é só uma e descarta todos. */
const guards = new Set<() => void>();

/* Pede confirmação ao fechar ou recarregar o separador e ao tocar num link. O botão "retroceder" não se consegue apanhar. */
export function useLeaveGuard(dirty: boolean, discard: () => void) {
  const router = useRouter();
  const latest = useRef(discard);
  useEffect(() => { latest.current = discard; });
  useEffect(() => {
    if (!dirty) return;
    const forget = () => latest.current();
    guards.add(forget);
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = async (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || link.target === "_blank" || link.origin !== location.origin) return;
      if (link.pathname === location.pathname && link.search === location.search) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!(await confirm(leaveQuestion))) return;
      for (const discardOne of [...guards]) discardOne();
      router.push(link.pathname + link.search + link.hash);
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      guards.delete(forget);
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, router]);
}

/* Depois de uma gravação recusada, o foco vai para o primeiro campo com erro. */
export function useErrorFocus<E extends HTMLElement>(errors: Record<string, string>) {
  const ref = useRef<E>(null);
  useEffect(() => {
    if (Object.keys(errors).length) ref.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-error] input, [data-error] button')?.focus();
  }, [errors]);
  return ref;
}

/* Para diálogos que só se montam enquanto estão abertos: fecham primeiro, para o foco voltar a quem os abriu, e só depois desmontam. */
export function useClosing(onClose: () => void): [boolean, () => void] {
  const [open, setOpen] = useState(true);
  return [open, () => {
    setOpen(false);
    setTimeout(onClose, 50);
  }];
}

/* O Gravar de um grupo de campos, no fim dele e sempre à vista. `what` completa o nome dos botões para quem não vê a página. */
export function SaveRow({ dirty, saving, label = "Gravar", what, onSave, onDiscard, children }: { dirty: boolean; saving: boolean; label?: string; what?: string; onSave: () => void; onDiscard: () => void; children?: ReactNode }) {
  useLeaveGuard(dirty, onDiscard);
  const suffix = what && <span className="visually-hidden"> {what}</span>;
  return (
    <div className={css.row}>
      {children}
      <Button variant="fill" color="primary" disabled={!dirty || saving} aria-busy={saving} onClick={onSave}>{saving ? "A gravar…" : label}{suffix}</Button>
      {dirty && <Button variant="ghost" disabled={saving} onClick={onDiscard}>Descartar{suffix}</Button>}
    </div>
  );
}

/* Painel de edição com o seu Gravar. Montar só quando há algo para editar; onClose desmonta. */
export function EditDrawer({ title, dirty, saveLabel = "Gravar", onSave, onClose, children }: {
  title: string; dirty: boolean; saveLabel?: string;
  /* Devolve os erros por campo ({} se for geral), ou null se gravou. */
  onSave: () => Promise<Result<unknown>>;
  onClose: () => void;
  children: (errors: Record<string, string>) => ReactNode;
}) {
  const formId = useId();
  const [open, setOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; fields: Record<string, string> } | null>(null);
  const [none] = useState({});
  const fields = error?.fields ?? none;
  const form = useErrorFocus<HTMLFormElement>(fields);
  const phase = useRef<"open" | "asking" | "done">("open");
  useLeaveGuard(dirty && open, onClose);

  const finish = () => {
    phase.current = "done";
    setOpen(false); // fecha primeiro, para o foco voltar a quem abriu
    setTimeout(onClose, 50);
  };
  const close = async () => {
    if (phase.current !== "open") return;
    if (!dirty) return finish();
    phase.current = "asking";
    setOpen(false);
    if (await confirm(leaveQuestion)) return finish();
    phase.current = "open";
    setOpen(true);
  };
  const save = async () => {
    if (saving) return;
    setSaving(true);
    const result = await run(onSave);
    setSaving(false);
    if (result.ok) finish();
    else setError({ message: result.error, fields: result.fields ?? {} });
  };

  return (
    <Drawer open={open} preventClose={saving} onClose={close} title={title} hideClose className={css.drawer} footer={
      <>
        <Button variant="ghost" onClick={close} disabled={saving}>Cancelar</Button>
        <Button type="submit" form={formId} variant="fill" color="primary" disabled={saving} aria-busy={saving}>{saving ? "A gravar…" : saveLabel}</Button>
      </>
    }>
      <form id={formId} ref={form} noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <fieldset disabled={saving} className={`${css.fields} ${css.stack}`}>
          {error && !Object.keys(error.fields).length && <Banner color="danger" title={error.message} />}
          {children(fields)}
        </fieldset>
      </form>
    </Drawer>
  );
}
