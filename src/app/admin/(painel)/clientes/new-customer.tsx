"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, Input, Modal, Select, Textarea, toast } from "uizg";
import { EditDrawer } from "../components/save";
import { addCustomer, type AddressForm, type CustomerForm, type EntryLink as Entry } from "./actions";
import css from "./clientes.module.css";
import { EntryLink } from "./entry-link";

type Fields = CustomerForm & AddressForm;
const blank: Fields = { name: "", phone: "", address: "", zoneId: "", notes: "", companyName: "", discountPercent: "" };

/* No topo da lista. Depois de criar, mostra logo o link de entrada. */
export function NewCustomer({ zones }: { zones: { id: number; name: string }[] }) {
  const router = useRouter();
  const [form, setForm] = useState<Fields | null>(null);
  const [made, setMade] = useState<{ id: number; name: string; entry: Entry } | null>(null);
  const [shown, setShown] = useState(false);
  const field = (name: keyof Fields) => ({ value: form?.[name] ?? "", onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...(f ?? blank), [name]: e.target.value })) });
  return (
    <>
      <Button icon="plus" variant="fill" color="primary" onClick={() => setForm(blank)}>Novo cliente</Button>
      {form && (
        <EditDrawer title="Novo cliente" saveLabel="Criar cliente" dirty={Object.values(form).some(Boolean)} onClose={() => { setForm(null); setShown(true); }}
          onSave={async () => {
            const result = await addCustomer(form);
            if (!result.ok) return result;
            const { id, entry } = result.data;
            if (entry) setMade({ id, name: form.name.trim(), entry });
            else {
              setMade(null);
              toast({ title: "Este número já tinha ficha", description: "Nada foi mudado.", color: "warning" });
              router.push(`/admin/clientes/${id}`);
            }
            return result;
          }}>
          {(errors) => (
            <>
              <Field label="Nome" hint={errors.name} error={!!errors.name}><Input autoComplete="off" maxLength={120} {...field("name")} /></Field>
              <Field label="Telemóvel" hint={errors.phone ?? "Se já houver uma ficha com este número, abre-se essa."} error={!!errors.phone}><Input type="tel" autoComplete="off" {...field("phone")} /></Field>
              <Field label="Zona" hint={errors.zoneId} error={!!errors.zoneId}>
                <Select options={[{ value: "", label: "Por indicar" }, ...zones.map((z) => ({ value: String(z.id), label: z.name }))]} {...field("zoneId")} />
              </Field>
              <Field label="Morada" hint={errors.address} error={!!errors.address}><Input autoComplete="off" maxLength={500} {...field("address")} /></Field>
              <Field label="Notas internas" hint={errors.notes ?? "Só a equipa vê."} error={!!errors.notes}><Textarea rows={4} maxLength={10_000} {...field("notes")} /></Field>
            </>
          )}
        </EditDrawer>
      )}
      <Modal open={shown && !!made} onClose={() => { setShown(false); setMade(null); }} hideClose title={`${made?.name || "Cliente"}: link de entrada na loja`}
        footer={<><Button variant="ghost" onClick={() => { setShown(false); setMade(null); }}>Fechar</Button><Button onClick={() => { setShown(false); setMade(null); router.push(`/admin/clientes/${made!.id}`); }}>Abrir a ficha</Button></>}>
        {made && <div className={css.stack}><EntryLink entry={made.entry} /></div>}
      </Modal>
    </>
  );
}
