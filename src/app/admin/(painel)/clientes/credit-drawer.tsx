"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button, Field, Input, Radio, Select, toast } from "uizg";
import { creditSources, sourceLabels, type CreditSource } from "@/lib/credits";
import { formatEuro, parseEuro } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import type { Result } from "@/server/admin";
import { EditDrawer } from "../components/save";
import { grantCredits, type CreditForm } from "./actions";
import css from "./clientes.module.css";

export type Method = { id: number; name: string };
export type CreditStart = Pick<CreditForm, "amount" | "source" | "methodId">;
export const noStart: CreditStart = { amount: "", source: "", methodId: "" };

const explained: Record<CreditSource, string> = {
  troca: "Paga um serviço ou é uma oferta. Conta como desconto nos pedidos.",
  pago_antes: "O cliente já pagou este valor. Conta como receita quando for usado.",
};
const euros = (amount: string) => formatEuro(parseEuro(amount) ?? 0);

type Props = {
  title: string; saveLabel: string; start: CreditStart; methods: Method[]; today: string;
  balances?: Record<CreditSource, number>; // só ao retirar: de onde pode sair
  contact?: boolean; // pede o telemóvel e o nome
  onSave: (form: CreditForm, contact: { phone: string; name: string }) => Promise<Result<unknown>>;
  onClose: () => void;
};

/* Adicionar, retirar ou atribuir a um telemóvel. Montar só enquanto está aberta: a chave contra repetições é a desta abertura. */
export function CreditDrawer({ title, saveLabel, start, methods, today, balances, contact, onSave, onClose }: Props) {
  const group = useId();
  const [who, setWho] = useState({ phone: "", name: "" });
  const [form, setForm] = useState<CreditForm>(() => ({ ...start, receivedOn: today, note: "", key: crypto.randomUUID() }));
  const set = (patch: Partial<CreditForm>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = !!(who.phone || who.name || form.note) || form.amount !== start.amount || form.source !== start.source;
  return (
    <EditDrawer title={title} dirty={dirty} saveLabel={saveLabel} onSave={() => onSave(form, who)} onClose={onClose}>
      {(errors) => (
        <>
          {contact && (
            <>
              <Field label="Telemóvel" hint={errors.phone} error={!!errors.phone}><Input type="tel" autoComplete="off" value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} /></Field>
              <Field label="Nome (opcional)" hint={errors.name ?? "Só para uma ficha nova. Se o número já tiver ficha, o nome não muda."} error={!!errors.name}>
                <Input autoComplete="off" maxLength={120} value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} />
              </Field>
            </>
          )}
          <Field label="Valor (€)" hint={errors.amount} error={!!errors.amount}><Input inputMode="decimal" autoComplete="off" placeholder="0,00" value={form.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
          <fieldset className={css.sources} data-error={errors.source ? "" : undefined} aria-describedby={errors.source ? `${group}-erro` : undefined}>
            <legend>Origem</legend>
            {creditSources.map((source) => (
              <Radio key={source} name={group} checked={form.source === source} onChange={() => set({ source })} disabled={balances && !balances[source]}
                label={sourceLabels[source]} description={balances ? `Saldo: ${formatEuro(balances[source])}` : explained[source]} />
            ))}
            {errors.source && <p id={`${group}-erro`} className={css.error}>{errors.source}</p>}
          </fieldset>
          {!balances && form.source === "pago_antes" && (
            <>
              <Field label="Método de pagamento" hint={errors.methodId} error={!!errors.methodId}>
                <Select value={form.methodId} placeholder="Escolher método" onChange={(e) => set({ methodId: e.target.value })} options={methods.map((m) => ({ value: String(m.id), label: m.name }))} />
              </Field>
              <Field label="O dinheiro entrou em" hint={errors.receivedOn} error={!!errors.receivedOn}><Input type="date" max={today} value={form.receivedOn} onChange={(e) => set({ receivedOn: e.target.value })} /></Field>
            </>
          )}
          <Field label="Motivo (opcional)" hint={errors.note ?? "Só a equipa vê."} error={!!errors.note}><Input autoComplete="off" maxLength={200} value={form.note} onChange={(e) => set({ note: e.target.value })} /></Field>
        </>
      )}
    </EditDrawer>
  );
}

/* No topo da lista: também serve para um telemóvel que nunca encomendou. */
export function GrantCredits({ methods, today }: { methods: Method[]; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon="plus" variant="fill" color="primary" onClick={() => setOpen(true)}>Atribuir créditos</Button>
      {open && (
        <CreditDrawer contact title="Atribuir créditos" saveLabel="Atribuir" start={noStart} methods={methods} today={today} onClose={() => setOpen(false)}
          onSave={async (form, contact) => {
            const result = await grantCredits(contact, form);
            if (!result.ok) return result;
            const { id, name, phone } = result.data;
            toast({ title: `${euros(form.amount)} atribuídos a ${name || formatPhone(phone)}`, color: "success" });
            router.push(`/admin/clientes/${id}`);
            return result;
          }} />
      )}
    </>
  );
}
