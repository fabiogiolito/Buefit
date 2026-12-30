"use client";

import { useOptimistic, useTransition } from "react";
import { Card, Switch, Text, toast } from "uizg";
import { shortMoment } from "@/lib/dates";
import { run, toastError } from "../../components/save";
import { WhatsAppButton } from "../../pedidos/badges";
import { changeNotices } from "../actions";
import css from "../clientes.module.css";

type Props = { id: number; phone: string; stopped: boolean; repliedAt: Date | null };

/* Grava logo, à parte da ficha. */
export function CustomerNotices({ id, phone, stopped, repliedAt }: Props) {
  const [pending, startTransition] = useTransition();
  const [on, setOn] = useOptimistic(!stopped);
  const change = (next: boolean) => pending || startTransition(async () => {
    setOn(next);
    const result = await run(() => changeNotices(id, next));
    if (!result.ok) return void toastError(result.error);
    toast({ title: next ? "O cliente volta a receber avisos" : "O cliente deixa de receber avisos", color: "success" });
  });
  return (
    <Card title="Avisos por WhatsApp">
      <div className={css.stack}>
        <Switch checked={on} aria-disabled={pending} onChange={(e) => change(e.target.checked)} label="Receber os avisos dos pedidos"
          description="Desliga se o cliente pedir para parar. Também o pode fazer sozinho, ao responder PARAR ou VOLTAR a um aviso. Os códigos para entrar na loja não mudam." />
        {repliedAt && <><Text>Respondeu a um aviso a {shortMoment(repliedAt)}.</Text><div><WhatsAppButton size="sm" phone={phone}>Abrir WhatsApp</WhatsAppButton></div></>}
      </div>
    </Card>
  );
}
