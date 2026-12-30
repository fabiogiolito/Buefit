"use client";

import { useState } from "react";
import { Banner, Button, Card, Field, Input, Select, Text, Textarea, toast } from "uizg";
import { SaveBar, run, useDraft, useErrorFocus } from "../../components/save";
import { saveCustomer, type CustomerForm as Fields, type SavedCustomer } from "../actions";
import css from "../clientes.module.css";

type Props = { id: number; version: string; saved: Fields; zones: { id: number; name: string }[]; oldPhones: string[]; sessions: number; hasCode: boolean };

export function CustomerForm({ id, version, saved, zones, oldPhones, sessions, hasCode }: Props) {
  const draft = useDraft(saved, version);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [other, setOther] = useState<SavedCustomer["other"]>(null);
  const form = useErrorFocus<HTMLDivElement>(errors);
  const field = (name: keyof Fields) => ({
    value: draft.draft[name], onChange: (e: { target: { value: string } }) => draft.setDraft((d) => ({ ...d, [name]: e.target.value })),
  });
  const reset = () => { setError(""); setErrors({}); setOther(null); };
  const save = async () => {
    if (saving) return;
    setSaving(true);
    const result = await run(() => saveCustomer(id, draft.version, draft.draft));
    setSaving(false);
    reset();
    if (!result.ok) {
      setErrors(result.fields ?? {});
      if (!result.fields) setError(result.error);
    } else if (result.data.other) {
      setOther(result.data.other);
      setErrors({ phone: "Este número já é de outro cliente." });
    } else {
      draft.saved();
      toast({ title: "Cliente gravado", color: "success" });
    }
  };
  return (
    <div ref={form} className={css.stack}>
      <Card title="Dados" description="Mudar estes dados não altera os pedidos já feitos.">
        <div className={css.stack}>
          <Field label="Nome" hint={errors.name} error={!!errors.name}><Input autoComplete="off" maxLength={120} {...field("name")} /></Field>
          <Field label="Telemóvel" hint={errors.phone ?? ((sessions || hasCode) && draft.draft.phone !== draft.base.phone ? "Mudar o número termina as sessões deste cliente na loja e anula o link de entrada." : undefined)} error={!!errors.phone}><Input type="tel" autoComplete="off" {...field("phone")} /></Field>
          {other && (
            <Banner color="warning" title={`Este número já é de ${other.name || "um cliente sem nome"}`} description="Nada foi gravado. Se for a mesma pessoa, junta os dois registos."
              actionsPosition="bottom" actions={<Button href={`/admin/clientes/${id}/juntar?com=${other.id}`}>Juntar os dois registos</Button>} />
          )}
          {oldPhones.length > 0 && <Text size="sm" tone="muted">Também reconhecido por {oldPhones.join(", ")}.</Text>}
          <Field label="Morada" hint={errors.address} error={!!errors.address}><Input autoComplete="off" maxLength={500} {...field("address")} /></Field>
          <Field label="Zona" hint={errors.zoneId} error={!!errors.zoneId}>
            <Select options={[{ value: "", label: "Por indicar" }, ...zones.map((z) => ({ value: String(z.id), label: z.name }))]} {...field("zoneId")} />
          </Field>
        </div>
      </Card>
      <Card title="Preços" description="Mudar o desconto não altera os pedidos já feitos.">
        <div className={css.stack}>
          <Field label="Desconto (%)" hint={errors.discountPercent} error={!!errors.discountPercent}><Input inputMode="numeric" autoComplete="off" maxLength={3} placeholder="0" {...field("discountPercent")} /></Field>
          <Field label="Empresa (opcional)" hint={errors.companyName} error={!!errors.companyName}><Input autoComplete="off" maxLength={120} {...field("companyName")} /></Field>
        </div>
      </Card>
      <Card title="Notas internas" description="Só a equipa vê. Uma nova encomenda não as apaga.">
        <Field label="Notas" hint={errors.notes} error={!!errors.notes}><Textarea rows={5} maxLength={10_000} {...field("notes")} /></Field>
      </Card>
      {error && <Banner color="danger" title={error} />}
      <SaveBar dirty={draft.dirty} saving={saving} onSave={save} onDiscard={() => { draft.discard(); reset(); }} />
    </div>
  );
}
