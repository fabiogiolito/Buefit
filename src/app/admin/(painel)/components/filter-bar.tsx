"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Button, ButtonGroup, Dropdown, Input, List, ListItem, Popover } from "uizg";
import { filterText, hasFilters, type FilterField } from "@/lib/filters";
import css from "./filter-bar.module.css";

const FILTER_BUTTON = "[data-filter-bar] [aria-haspopup=menu]";

/* O Next guarda escondidas as páginas de onde se saiu: só conta o que se vê. */
const focusVisible = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.checkVisibility())?.focus();

type Props = {
  fields: FilterField[];
  /* Editor próprio em vez da lista de valores, por chave. `apply` aplica e fecha. */
  editors?: Partial<Record<string, (apply: (value: string | null) => void) => ReactNode>>;
  search: string;
  searchLabel: string;
  placeholder: string;
  /* `replace`: já havia uma pesquisa, por isso não cria outra entrada no histórico. */
  onSearch: (text: string, replace: boolean) => void;
  /* `search` é o texto que está no campo, que pode ainda não ter sido enviado. */
  onChange: (key: string, value: string | null, search: string) => void;
  onClear: () => void;
};

/* A barra de filtros das listas: pesquisa, Filtrar, uma etiqueta por filtro e Limpar. Não guarda filtros: quem a usa
   tem-nos no URL (parâmetro `q` para a pesquisa). O FilterBar do uizg avisa a cada letra, junta vários valores por filtro e
   deita fora os vazios: não serve para filtros de um só valor com a pesquisa no URL. */
export function FilterBar({ fields, editors = {}, search, searchLabel, placeholder, onSearch, onChange, onClear }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const chips = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const shown = fields.filter((f) => f.value !== null || f.key === editing);
  const unused = fields.filter((f) => !shown.includes(f));
  const active = fields.filter((f) => f.value !== null).length;

  /* O campo acompanha o que está aplicado, menos enquanto se escreve. */
  const applied = JSON.stringify([search, fields.map((f) => f.value)]);
  useEffect(() => {
    if (!input.current || document.activeElement === input.current) return;
    clearTimeout(timer.current);
    input.current.value = JSON.parse(applied)[0];
  }, [applied]);
  useEffect(() => {
    const sync = () => {
      clearTimeout(timer.current);
      if (input.current) input.current.value = new URLSearchParams(location.search).get("q") ?? "";
    };
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      clearTimeout(timer.current);
    };
  }, []);

  /* A etiqueta nova pode nascer fora do ecrã, na linha que desliza. */
  useEffect(() => {
    if (editing) chips.current?.querySelector("[aria-expanded=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [editing]);

  const typed = () => input.current?.value.trim() ?? search;
  const submit = () => {
    clearTimeout(timer.current);
    if (typed() !== search) onSearch(typed(), !!search);
  };
  /* A espera acaba com o que estiver aplicado nessa altura, não com o de quando se escreveu. */
  const latest = useRef(submit);
  useEffect(() => { latest.current = submit; });

  const change = (key: string, value: string | null) => {
    clearTimeout(timer.current);
    onChange(key, value, typed());
  };
  const focusFilter = () => requestAnimationFrame(() => focusVisible(FILTER_BUTTON));
  const remove = (key: string) => {
    change(key, null);
    focusFilter();
  };
  const clear = () => {
    clearTimeout(timer.current);
    if (input.current) input.current.value = "";
    onClear();
    focusFilter();
  };
  /* Fechar sem valor tira a etiqueta, e com ela o foco. Quem tocou noutro sítio fica onde tocou. */
  const toggle = (key: string, open: boolean) => {
    setEditing(open ? key : null);
    if (!open) requestAnimationFrame(() => { if (document.activeElement === document.body) focusVisible(FILTER_BUTTON); });
  };

  return (
    <div className={css.bar} data-filter-bar="">
      <form role="search" className={css.search} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Input
          ref={input} type="search" icon="search" enterKeyHint="search" autoComplete="off" aria-label={searchLabel} placeholder={placeholder} defaultValue={search}
          onChange={() => { clearTimeout(timer.current); timer.current = setTimeout(() => latest.current(), 350); }}
        />
      </form>
      <Dropdown icon="listFilter" menuSize="md" label={<span className={css.label}>Filtrar{active > 0 && <><Badge variant="flat" color="primary" aria-hidden>{active}</Badge><span className="visually-hidden">, {active === 1 ? "1 ativo" : `${active} ativos`}</span></>}</span>}>
        {unused.length === 0 && <ListItem label="Os filtros já estão todos em uso" disabled />}
        {unused.map((f) => <ListItem key={f.key} icon={f.icon} label={f.label} onClick={() => (f.options || f.key in editors ? setEditing(f.key) : change(f.key, "sim"))} />)}
      </Dropdown>
      {(shown.length > 0 || hasFilters(search, fields)) && (
        <div ref={chips} className={css.chips}>
          {shown.map((f) => {
            const editor = editors[f.key];
            const name = <span className={css.value}>{f.value === null ? f.label : filterText(f)}</span>;
            if (!f.options && !editor) return <Button key={f.key} className={css.chip} icon={f.icon} trailingIcon="x" aria-label={`Tirar o filtro ${f.label}`} onClick={() => remove(f.key)}>{name}</Button>;
            return (
              <ButtonGroup key={f.key} className={css.chip}>
                <Popover
                  open={editing === f.key} onOpenChange={(open) => toggle(f.key, open)} panelLabel={f.label} panelClassName={editor ? undefined : css.panel}
                  trigger={(props) => <Button {...props} icon={f.icon}>{name}</Button>}
                  content={(close) => {
                    const apply = (value: string | null) => {
                      if (value !== f.value) change(f.key, value);
                      close();
                    };
                    return editor ? editor(apply) : (
                      <List navigable size="md">
                        {f.options!.map((o) => <ListItem key={o.value} label={o.label} selected={o.value === f.value} aria-current={undefined} aria-pressed={o.value === f.value} onClick={() => apply(o.value)} />)}
                      </List>
                    );
                  }}
                />
                {f.value !== null && <Button icon="x" aria-label={`Tirar o filtro ${f.label}`} onClick={() => remove(f.key)} />}
              </ButtonGroup>
            );
          })}
          {hasFilters(search, fields) && <Button variant="ghost" className={css.chip} onClick={clear}>Limpar</Button>}
        </div>
      )}
    </div>
  );
}

/* O botão de um estado vazio que muda a pesquisa ou os filtros. Desaparece depois de tocado, por isso o foco passa antes
   para `focus`: o Filtrar, se nada se disser. Um campo de pesquisa fica também vazio. */
export function ClearFilters({ href, onClear, label = "Limpar filtros", focus = FILTER_BUTTON }: { href?: string; onClear?: () => void; label?: string; focus?: string }) {
  return (
    <Button href={href} onClick={() => {
      focusVisible(focus);
      if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === "search") document.activeElement.value = "";
      onClear?.();
    }}>{label}</Button>
  );
}
