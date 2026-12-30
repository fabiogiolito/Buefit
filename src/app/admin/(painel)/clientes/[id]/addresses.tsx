"use client";

import { useState } from "react";
import { Badge, Button, Card, confirm, EmptyState, Field, Input, Select, Text, toast } from "uizg";
import type { CustomerAddress } from "@/db/addresses";
import { EditDrawer, run, toastError } from "../../components/save";
import { changeCustomerAddress, saveCustomerAddress, type AddressForm } from "../actions";
import css from "../clientes.module.css";

type Props = { id: number; addresses: CustomerAddress[]; zones: { id: number; name: string }[] };

/* As mesmas moradas que o cliente vê ao finalizar. Gravam logo, à parte dos outros dados. */
export function Addresses({ id, addresses, zones }: Props) {
  const [editing, setEditing] = useState<{ id: string | null; saved: AddressForm; form: AddressForm } | null>(null);
  const [busy, setBusy] = useState(false);
  const open = (a: CustomerAddress | null) => {
    const saved = { address: a?.address ?? "", zoneId: a?.zoneId ? String(a.zoneId) : "" };
    setEditing({ id: a?.id ?? null, saved, form: saved });
  };
  const change = async (a: CustomerAddress, what: "padrao" | "remover") => {
    if (busy) return;
    if (what === "remover" && !(await confirm({ title: "Remover esta morada?", description: `${a.address || "Sem morada"}. Os pedidos já feitos não mudam.`, confirmLabel: "Remover", cancelLabel: "Cancelar", danger: true }))) return;
    setBusy(true);
    const result = await run(() => changeCustomerAddress(id, a.id, what));
    setBusy(false);
    if (result.ok) toast({ title: what === "remover" ? "Morada removida" : "Morada padrão mudada", color: "success" });
    else toastError(result.error);
  };
  const field = (name: keyof AddressForm) => ({
    value: editing?.form[name] ?? "", onChange: (e: { target: { value: string } }) => setEditing((now) => now && { ...now, form: { ...now.form, [name]: e.target.value } }),
  });

  return (
    <Card title="Moradas" description="O cliente escolhe uma delas ao encomendar. Mudá-las não altera os pedidos já feitos.">
      <div className={css.stack}>
        {!addresses.length && <EmptyState size="sm" icon="mapPin" title="Ainda sem moradas" description="A do primeiro pedido fica guardada aqui." />}
        {addresses.length > 0 && (
          <ul className={css.addresses}>
            {addresses.map((a) => {
              const name = a.address || "Sem morada";
              return (
                <li key={a.id}>
                  <div className={css.row}><Text as="span" weight="medium">{name}</Text>{a.isDefault && <Badge variant="flat" color="primary">Padrão</Badge>}</div>
                  <Text size="sm" tone="muted">{zones.find((z) => z.id === a.zoneId)?.name ?? "Zona por indicar"}</Text>
                  <div className={css.row}>
                    <Button size="sm" variant="ghost" aria-label={`Editar: ${name}`} onClick={() => open(a)}>Editar</Button>
                    {!a.isDefault && <Button size="sm" variant="ghost" aria-disabled={busy} aria-label={`Tornar padrão: ${name}`} onClick={() => change(a, "padrao")}>Tornar padrão</Button>}
                    <Button size="sm" variant="ghost" color="danger" aria-disabled={busy} aria-label={`Remover: ${name}`} onClick={() => change(a, "remover")}>Remover</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div><Button icon="plus" onClick={() => open(null)}>Nova morada</Button></div>
      </div>
      {editing && (
        <EditDrawer title={editing.id ? "Editar morada" : "Nova morada"} dirty={JSON.stringify(editing.form) !== JSON.stringify(editing.saved)} onClose={() => setEditing(null)}
          onSave={() => saveCustomerAddress(id, editing.id, editing.form)}>
          {(errors) => (
            <>
              <Field label="Morada" hint={errors.address} error={!!errors.address}><Input autoComplete="off" maxLength={500} {...field("address")} /></Field>
              <Field label="Zona" hint={errors.zoneId} error={!!errors.zoneId}>
                <Select placeholder="Escolher zona" options={zones.map((z) => ({ value: String(z.id), label: z.name }))} {...field("zoneId")} />
              </Field>
            </>
          )}
        </EditDrawer>
      )}
    </Card>
  );
}
