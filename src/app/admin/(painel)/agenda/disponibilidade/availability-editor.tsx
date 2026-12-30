"use client";

import { useRef, useState } from "react";
import { Button, Choice, EmptyState, Field, Input, NumberInput, Text, toast } from "uizg";
import { formatRange, lisbonNow } from "@/lib/dates";
import { cutoffSentence, exceptionRuns, type DeliveryPlan, type DeliveryRules, type ExceptionRun } from "@/lib/delivery";
import css from "../../components/admin.module.css";
import { SaveBar, toastError, useDraft, useErrorFocus } from "../../components/save";
import { removeSpecialDays, saveRules, type RulesForm } from "../actions";
import { plural, SpecialDaysDrawer, useAvailability } from "../availability";

const WEEKDAYS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

export function AvailabilityEditor({ plan, now }: { plan: DeliveryPlan; now: string }) {
  const { draft, base, dirty, setDraft, discard, saved } = useDraft<RulesForm>(plan.rules, JSON.stringify(plan.rules));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const { save, dialog } = useAvailability();
  const form = useErrorFocus<HTMLFieldSetElement>(errors);
  const set = (patch: Partial<RulesForm>) => setDraft((d) => ({ ...d, ...patch }));
  const instant = new Date(now);
  const today = lisbonNow(instant).date;
  const complete = [draft.dailyCapacity, draft.minDays, draft.horizonDays].every((n) => n !== null) && draft.cutoffTime !== "";

  const submit = async () => {
    setSaving(true);
    const result = await save((confirmed) => saveRules(draft, base as DeliveryRules, confirmed));
    setSaving(false);
    setErrors(result.ok ? {} : result.fields ?? {});
    if (!result.ok) return toastError(result.error);
    saved();
    toast({ title: "Regras guardadas. Já estão na loja.", color: "success" });
  };
  const label = (run: ExceptionRun) => formatRange(run.from, run.to, run.from.slice(0, 4) !== today.slice(0, 4) || run.to.slice(0, 4) !== today.slice(0, 4));
  const remove = async (run: ExceptionRun) => {
    const result = await save((confirmed) => removeSpecialDays(run, confirmed));
    if (!result.ok) return toastError(result.error);
    toast({ title: `${label(run)}: voltou às regras gerais`, color: "success" });
  };
  const runs = exceptionRuns(plan.exceptions);

  return (
    <div className={css.page}>
      <div className={css.header}>
        <Text size="title" as="h1">Disponibilidade</Text>
        <Button href="/admin/agenda" icon="arrowLeft">Semana</Button>
      </div>

      <section className={css.stack} aria-label="Regras gerais">
        <Text as="h2" size="lg" weight="medium">Regras gerais</Text>
        <fieldset ref={form} disabled={saving} className={`${css.fields} ${css.stack}`}>
          <fieldset className={`${css.fields} ${css.tight}`}>
            <legend style={{ padding: 0, marginBottom: "var(--space-2)" }}>Dias da semana com entrega</legend>
            <div className={css.row}>
              {WEEKDAYS.map((name, i) => {
                const on = draft.weekdays.includes(i + 1);
                return <Choice key={name} inline title={name} checked={on} onChange={() => set({ weekdays: on ? draft.weekdays.filter((d) => d !== i + 1) : [...draft.weekdays, i + 1].sort() })} />;
              })}
            </div>
          </fieldset>
          <Field label="Encomendas por dia" error={!!errors.dailyCapacity} hint={errors.dailyCapacity ?? "Conta encomendas, não marmitas. Quando enche, o dia fecha na loja."}>
            <NumberInput hideStepper min={1} max={1000} value={draft.dailyCapacity} onValueChange={(dailyCapacity) => set({ dailyCapacity })} />
          </Field>
          <Field label="Antecedência mínima (dias)" error={!!errors.minDays} hint={errors.minDays ?? "0 é encomendar para o próprio dia."}>
            <NumberInput hideStepper min={0} max={30} value={draft.minDays} onValueChange={(minDays) => set({ minDays })} />
          </Field>
          <Field label="Hora limite" error={!!errors.cutoffTime} hint={errors.cutoffTime ?? "Hora de Lisboa. A partir desta hora já não dá."}>
            <Input type="time" value={draft.cutoffTime} onChange={(e) => set({ cutoffTime: e.target.value.slice(0, 5) })} />
          </Field>
          <Field label="Até quantos dias à frente se pode escolher" error={!!errors.horizonDays} hint={errors.horizonDays}>
            <NumberInput hideStepper min={1} max={365} value={draft.horizonDays} onValueChange={(horizonDays) => set({ horizonDays })} />
          </Field>
          <div className={css.preview} role="status">{complete ? cutoffSentence({ rules: draft as DeliveryRules, exceptions: plan.exceptions }, instant) : "Preenche todos os campos para ver o que muda na loja."}</div>
        </fieldset>
      </section>

      <section className={css.stack} aria-label="Dias especiais">
        <div className={css.header}>
          <Text as="h2" size="lg" weight="medium">Dias especiais</Text>
          <Button ref={addButton} size="sm" icon="plus" onClick={() => setAdding(true)}>Adicionar</Button>
        </div>
        {!runs.length && <EmptyState size="sm" icon="calendarDays" title="Sem dias especiais" description="Marca aqui folgas, férias ou dias extra."
          actions={<Button icon="plus" onClick={() => { addButton.current?.focus(); setAdding(true); }}>Adicionar</Button>} />}
        <ul className={css.tight} style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {runs.map((run) => (
            <li key={run.from} className={css.item}>
              <div className={css.itemText}>
                <Text weight="medium" className={css.wrap}>{label(run)}{run.note && ` · ${run.note}`}</Text>
                <Text size="sm" tone="muted">{run.closed ? "Fechado" : run.capacity === null ? "Aberto com a capacidade habitual" : plural(run.capacity, "encomenda", "encomendas")}</Text>
              </div>
              <Button variant="ghost" icon="trash" aria-label={`Remover ${label(run)}`} onClick={() => remove(run)} />
            </li>
          ))}
        </ul>
      </section>

      <SaveBar dirty={dirty} saving={saving} saveLabel="Guardar" onSave={submit} onDiscard={() => { discard(); setErrors({}); }} />
      {adding && <SpecialDaysDrawer save={save} today={today} exceptions={plan.exceptions} onClose={() => setAdding(false)} />}
      {dialog}
    </div>
  );
}
