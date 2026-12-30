"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Badge, Button, Choice, confirm, Field, Input, Select, Text } from "uizg";
import type { ShopZone } from "@/lib/cart";
import { formatEuro } from "@/lib/format";
import type { Me } from "@/server/customer";
import { isEnter } from "../phone-login";
import { changeMyAddress, saveMyAddress, type AddressChange } from "./address-actions";
import styles from "../encomendar.module.css";
import css from "./finalizar.module.css";

type Address = Me["addresses"][number];
const failures: Record<Extract<AddressChange, { ok: false }>["reason"], string> = {
  sessao: "A tua sessão terminou. Usa outra vez o teu código de cliente.",
  invalida: "Confirma a morada e a zona e tenta outra vez.",
  missing: "Esta morada já não existe.",
  repetida: "Já tens esta morada na lista.",
  limite: "Já tens o máximo de moradas. Remove uma para guardares outra.",
  erro: "Não foi possível gravar. Tenta outra vez.",
};

type Props = {
  addresses: Address[]; zones: ShopZone[]; chosen: Address; error?: string;
  editing: string | null; // o id da que se está a editar, "nova", ou null
  onEditing: (editing: string | null) => void;
  onChoose: (id: string, zoneId: number | null) => void;
};

/* As moradas de quem está identificado. As ações gravam logo, sem esperar pelo pedido, e ficam fora do rádio. */
export function AddressPicker({ addresses, zones, chosen, error, editing, onEditing, onChoose }: Props) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const root = useRef<HTMLFieldSetElement>(null);
  const describedBy = useId();

  /* O botão que tinha o foco pode desaparecer: ao chegar a lista nova, vai para a morada certa. */
  const next = useRef<string | null>(null);
  useEffect(() => {
    if (!next.current) return;
    root.current?.querySelector<HTMLElement>(next.current)?.focus();
    next.current = null;
  }, [addresses]);

  const work = async (action: () => Promise<AddressChange>, focus: (id: string) => string) => {
    if (busy) return null;
    setBusy(true);
    setFailure(null);
    const result = await action().catch((): AddressChange => ({ ok: false, reason: "erro" }));
    setBusy(false);
    if (!result.ok) {
      setFailure(failures[result.reason]);
      return null;
    }
    next.current = focus(result.id);
    // A lista nova pode já ter chegado.
    requestAnimationFrame(() => { if (next.current && document.activeElement === document.body) root.current?.querySelector<HTMLElement>(next.current)?.focus(); });
    return result.id;
  };
  const save = async (id: string | null, address: string, zoneId: number) => {
    const saved = await work(() => saveMyAddress(id, address, zoneId), (id) => `[data-address="${id}"]`);
    if (!saved) return;
    if (!id || id === chosen.id) onChoose(saved, zoneId);
    onEditing(null);
  };
  const remove = async (a: Address) => {
    if (!(await confirm({ title: "Remover esta morada?", description: `${a.address}. Os pedidos já feitos não mudam.`, confirmLabel: "Remover", cancelLabel: "Cancelar", danger: true }))) return;
    await work(() => changeMyAddress(a.id, "remover"), () => "input:checked, [data-new]");
  };
  const open = (id: string) => { setFailure(null); onEditing(id); };
  const cancel = () => {
    const back = editing === "nova" ? "[data-new]" : `[data-edit="${editing}"]`;
    setFailure(null);
    onEditing(null);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(back)?.focus());
  };
  const editor = (a: Address | null) => (
    <AddressEditor saved={a} zones={zones} busy={busy} failure={failure} onSave={(address, zoneId) => save(a?.id ?? null, address, zoneId)} onCancel={cancel} />
  );

  return (
    <fieldset ref={root} className={css.group} aria-describedby={describedBy}>
      <legend>Morada de entrega</legend>
      <ul className={css.options}>
        {addresses.map((a) => {
          const zone = zones.find((z) => z.id === a.zoneId);
          return (
            <li key={a.id} className={css.option}>
              <Choice type="radio" name="morada" value={a.id} data-address={a.id} checked={a.id === chosen.id} onChange={() => onChoose(a.id, a.zoneId)}
                title={a.address} description={zone?.name ?? "Zona por escolher"} trailing={<>{zone && formatEuro(zone.feeCents)}{a.isDefault && <Badge variant="flat" color="primary">Padrão</Badge>}</>} />
              {editing === a.id ? editor(a) : (
                <div className={styles.actions}>
                  <Button size="sm" variant="ghost" data-edit={a.id} aria-label={`Editar: ${a.address}`} onClick={() => open(a.id)}>Editar</Button>
                  {!a.isDefault && <Button size="sm" variant="ghost" aria-disabled={busy} aria-label={`Tornar padrão: ${a.address}`} onClick={() => work(() => changeMyAddress(a.id, "padrao"), (id) => `[data-address="${id}"]`)}>Tornar padrão</Button>}
                  <Button size="sm" variant="ghost" aria-disabled={busy} aria-label={`Remover: ${a.address}`} onClick={() => remove(a)}>Remover</Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {editing === "nova" ? editor(null) : <div><Button size="sm" icon="plus" data-new onClick={() => open("nova")}>Nova morada</Button></div>}
      <div id={describedBy} role="status">{(error || (failure && !editing)) && <p className={styles.error}>{error ?? failure}</p>}</div>
    </fieldset>
  );
}

function AddressEditor({ saved, zones, busy, failure, onSave, onCancel }: {
  saved: Address | null; zones: ShopZone[]; busy: boolean; failure: string | null; onSave: (address: string, zoneId: number) => void; onCancel: () => void;
}) {
  const [address, setAddress] = useState(saved?.address ?? "");
  const [zoneId, setZoneId] = useState(zones.some((z) => z.id === saved?.zoneId) ? String(saved!.zoneId) : "");
  const [tried, setTried] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.querySelector("input")?.focus(); }, []);
  const submit = () => {
    setTried(true);
    if (address.trim() && zoneId) return onSave(address.trim(), Number(zoneId));
    root.current?.querySelector<HTMLElement>(address.trim() ? "select" : "input")?.focus();
  };
  const noAddress = tried && !address.trim();
  const noZone = tried && !zoneId;
  return (
    // Sem <form>: vive dentro do de finalizar, e Enter grava a morada em vez de enviar o pedido.
    <div ref={root} role="group" aria-label={saved ? "Editar morada" : "Nova morada"} className={css.editor} data-address-editor onKeyDown={(e) => { if (isEnter(e)) submit(); }}>
      <Field label="Morada" error={noAddress} hint={noAddress ? "Escreve a morada de entrega." : undefined}>
        <Input autoComplete="street-address" maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} />
      </Field>
      <Field label="Zona de entrega" error={noZone} hint={noZone ? "Escolhe a zona de entrega." : undefined}>
        <Select block placeholder="Escolher zona" value={zoneId} onChange={(e) => setZoneId(e.target.value)} options={zones.map((z) => ({ value: String(z.id), label: `${z.name} — ${formatEuro(z.feeCents)}` }))} />
      </Field>
      {failure && <Text size="sm" role="alert" className={styles.error}>{failure}</Text>}
      <div className={styles.actions}>
        <Button variant="fill" color="primary" aria-disabled={busy} onClick={submit}>{busy ? "A gravar…" : "Gravar morada"}</Button>
        <Button variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}
