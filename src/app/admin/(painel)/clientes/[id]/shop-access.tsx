"use client";

import { useState } from "react";
import { Button, Card, confirm, Text, toast } from "uizg";
import { formatDate, formatTime, lisbonNow } from "@/lib/dates";
import { run, toastError } from "../../components/save";
import { endCustomerSessions } from "../actions";
import css from "../clientes.module.css";

export function ShopAccess({ id, lastLoginAt, sessions }: { id: number; lastLoginAt: Date | null; sessions: number }) {
  const [busy, setBusy] = useState(false);
  const end = async () => {
    if (busy || !(await confirm({
      title: "Terminar as sessões deste cliente?", description: "Para voltar a entrar na loja, tem de pedir um código novo. Os pedidos já feitos não mudam.",
      confirmLabel: "Terminar sessões", cancelLabel: "Cancelar",
    }))) return;
    setBusy(true);
    const result = await run(() => endCustomerSessions(id));
    setBusy(false);
    if (!result.ok) return toastError(result.error);
    toast({ title: "Sessões terminadas", color: "success" });
  };
  return (
    <Card title="Entrada na loja">
      <div className={css.stack}>
        <Text>{lastLoginAt
          ? `Entrou pela última vez a ${formatDate(lisbonNow(lastLoginAt).date, "numeric")}, ${formatTime(lastLoginAt)}. ${sessions ? `Sessão aberta em ${sessions} ${sessions === 1 ? "aparelho" : "aparelhos"}.` : "Sem sessões abertas."}`
          : "Nunca entrou com código."}</Text>
        {sessions > 0 && <div><Button icon="logOut" aria-disabled={busy} onClick={end}>Terminar sessões</Button></div>}
      </div>
    </Card>
  );
}
