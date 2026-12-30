"use client";

import Link from "next/link";
import { useState } from "react";
import { Banner, Button, Dropdown, Field, Input, ListItem, Modal, NumberInput, Segmented, Text, toast } from "uizg";
import type { AffectedDay } from "@/db/agenda";
import { addDays, formatDate, formatRange, isDate } from "@/lib/dates";
import type { DeliveryException, DayState } from "@/lib/delivery";
import { orderNumber } from "@/lib/format";
import { StatusBadge, WhatsAppButton } from "../pedidos/badges";
import css from "../components/admin.module.css";
import { EditDrawer, run, toastError } from "../components/save";
import { removeSpecialDays, saveSpecialDays, type AvailabilityResult, type SpecialDays } from "./actions";

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/* Grava uma mudança de disponibilidade. Se deixar pedidos sem entrega, mostra-os e pergunta antes de gravar. */
export function useAvailability() {
  const [question, setQuestion] = useState<{ days: AffectedDay[]; answer: (yes: boolean) => void } | null>(null);
  const [open, setOpen] = useState(false);

  const save = async (action: (confirmed: boolean) => Promise<AvailabilityResult>): Promise<AvailabilityResult> => {
    const result = await run(() => action(false));
    if (!result.ok || !result.data.affected.length) return result;
    const yes = await new Promise<boolean>((answer) => { setQuestion({ days: result.data.affected, answer }); setOpen(true); });
    setOpen(false);
    return yes ? run(() => action(true)) : { ok: false, error: "Nada foi gravado. Estes dias continuam com entregas." };
  };

  const total = question?.days.reduce((sum, d) => sum + d.orders.length, 0) ?? 0;
  const dialog = (
    <Modal open={open} onClose={() => question?.answer(false)} hideClose size="lg" title={`Há ${plural(total, "pedido", "pedidos")} em dias que vão ficar sem entregas`}
      description="Os pedidos não mudam de dia sozinhos. Combina com cada cliente e muda a data no pedido."
      footer={<><Button onClick={() => question?.answer(false)}>Cancelar</Button><Button variant="fill" color="danger" onClick={() => question?.answer(true)}>Fechar mesmo assim</Button></>}>
      <div className={css.stack}>
        {question?.days.map((day) => (
          <section key={day.date} className={css.tight}>
            <Text as="h3" weight="bold">{formatDate(day.date)}</Text>
            <ul className={css.tight} style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {day.orders.map((o) => (
                <li key={o.id} className={css.item}>
                  <div className={css.itemText}>
                    <Link href={`/admin/pedidos/${o.id}`} target="_blank" className={css.itemName} style={{ textDecoration: "underline" }}>{orderNumber(o.reference)} {o.name || "Sem nome"}<span className="visually-hidden"> (abre num separador novo)</span></Link>
                    <div className={css.row}><Text size="sm" tone="muted">{o.zoneName}</Text><StatusBadge status={o.status} /></div>
                  </div>
                  {o.phone && <WhatsAppButton phone={o.phone} aria-label={`WhatsApp de ${o.name || orderNumber(o.reference)} (abre num separador novo)`} />}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
  return { save, dialog };
}
type Save = ReturnType<typeof useAvailability>["save"];

/* Fechar dias ou mudar a capacidade de um. `day` fixa a data, quando se abre a partir da semana. */
export function SpecialDaysDrawer({ save, today, exceptions, initial, day, onClose }: {
  save: Save; today: string; exceptions: DeliveryException[]; initial?: Partial<SpecialDays>; day?: string; onClose: () => void;
}) {
  const [start] = useState<SpecialDays>({ from: day ?? "", to: day ?? "", closed: true, capacity: null, note: "", ...initial });
  const [value, setValue] = useState(start);
  const { from, closed } = value;
  const to = closed ? value.to || from : from;
  const set = (patch: Partial<SpecialDays>) => setValue((v) => ({ ...v, ...patch }));
  const replaced = !day && isDate(from) ? exceptions.filter((e) => e.date >= from && e.date <= to).length : 0;
  return (
    <EditDrawer title={!day ? "Adicionar dia especial" : closed ? `Fechar ${formatDate(day)}` : `Capacidade de ${formatDate(day)}`} saveLabel="Guardar"
      dirty={JSON.stringify(value) !== JSON.stringify(start)} onClose={onClose}
      onSave={async () => {
        const result = await save((confirmed) => saveSpecialDays({ ...value, to }, confirmed));
        if (result.ok) toast({ title: closed ? `Sem entregas: ${formatRange(from, to)}` : `${formatRange(from, from)}: ${plural(value.capacity!, "encomenda", "encomendas")}`, color: "success" });
        return result;
      }}>
      {(errors) => (
        <>
          {!day && <Segmented aria-label="Tipo de dia especial" block value={closed ? "fechado" : "capacidade"} onChange={(v) => set({ closed: v === "fechado" })}
            items={[{ value: "fechado", label: "Fechado" }, { value: "capacidade", label: "Capacidade diferente" }]} />}
          {!day && <Field label={closed ? "Primeiro dia" : "Dia"} error={!!errors.from} hint={errors.from}>
            <Input type="date" min={today} value={from} onChange={(e) => set({ from: e.target.value })} />
          </Field>}
          {!day && closed && <Field label="Último dia (opcional)" error={!!errors.to} hint={errors.to ?? "Deixa vazio para fechar só um dia."}>
            <Input type="date" min={from || today} max={isDate(from) ? addDays(from, 365) : undefined} value={value.to} onChange={(e) => set({ to: e.target.value })} />
          </Field>}
          {closed
            ? <Field label="Motivo (opcional)" error={!!errors.note} hint={errors.note ?? "Por exemplo Férias ou Feriado. Só a equipa vê."}><Input maxLength={80} value={value.note} onChange={(e) => set({ note: e.target.value })} /></Field>
            : <Field label="Encomendas nesse dia" error={!!errors.capacity} hint={errors.capacity ?? "Num dia da semana sem entregas, abre esse dia como dia extra."}>
                <NumberInput hideStepper min={1} max={1000} value={value.capacity} onValueChange={(capacity) => set({ capacity })} />
              </Field>}
          {replaced > 0 && <Banner color="warning" title={replaced === 1 ? "1 destes dias já tem uma regra especial" : `${replaced} destes dias já têm uma regra especial`} description="Vai ser substituída por esta." />}
        </>
      )}
    </EditDrawer>
  );
}

/* Menu de um dia na semana. */
export function DayMenu({ date, today, state, usual, special, capacity }: { date: string; today: string; state: DayState; usual: boolean; special: boolean; capacity: number }) {
  const { save, dialog } = useAvailability();
  const [editing, setEditing] = useState<"fechar" | "capacidade" | null>(null);
  const closed = state === "fechado" || state === "sem-entregas";
  const restore = async () => {
    const result = await save((confirmed) => removeSpecialDays({ from: date, to: date }, confirmed));
    if (!result.ok) return toastError(result.error);
    toast({ title: closed ? `${formatDate(date)}: dia reaberto` : `${formatDate(date)}: voltou às regras gerais`, color: "success" });
  };
  return (
    <>
      <Dropdown icon="more" hideChevron variant="ghost" align="right" menuSize="md" triggerLabel={`Opções de ${formatDate(date)}`}>
        {closed && usual && <ListItem icon="calendarDays" label="Reabrir o dia" onClick={restore} />}
        {closed && !usual && <ListItem icon="calendarDays" label="Abrir como dia extra" onClick={() => setEditing("capacidade")} />}
        {!closed && <ListItem icon="ban" label="Fechar o dia" onClick={() => setEditing("fechar")} />}
        {!closed && <ListItem icon="edit" label="Mudar a capacidade" onClick={() => setEditing("capacidade")} />}
        {!closed && special && <ListItem icon="refresh" label="Voltar às regras gerais" onClick={restore} />}
      </Dropdown>
      {editing && <SpecialDaysDrawer save={save} today={today} day={date} exceptions={[]} initial={{ closed: editing === "fechar", capacity: capacity || null }} onClose={() => setEditing(null)} />}
      {dialog}
    </>
  );
}
