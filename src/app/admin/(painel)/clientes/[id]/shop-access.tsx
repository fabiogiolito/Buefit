"use client";

import { useLayoutEffect, useState } from "react";
import { Button, Card, confirm, Text, toast } from "uizg";
import { formatDate, formatTime, lisbonNow } from "@/lib/dates";
import type { Result } from "@/server/admin";
import { run, toastError } from "../../components/save";
import { createEntryLink, endCustomerSessions, removeEntryLink, type EntryLink as Entry } from "../actions";
import css from "../clientes.module.css";
import { EntryLink } from "../entry-link";

const when = (at: Date) => `${formatDate(lisbonNow(at).date, "numeric")}, ${formatTime(at)}`;

type Props = { id: number; lastLoginAt: Date | null; accessCodeAt: Date | null; sessions: number };

export function ShopAccess({ id, lastLoginAt, accessCodeAt, sessions }: Props) {
  const [busy, setBusy] = useState(false);
  const [entry, setEntry] = useState<Entry | null>(null);
  useLayoutEffect(() => () => setEntry(null), []); // o Next guarda a página escondida: ao voltar, o código já não está

  const act = async <T,>(question: { title: string; description: string; confirmLabel: string } | null, work: () => Promise<Result<T>>, done: (data: T) => void) => {
    if (busy || (question && !(await confirm({ ...question, cancelLabel: "Cancelar", danger: true })))) return;
    setBusy(true);
    const result = await run(work);
    setBusy(false);
    if (result.ok) done(result.data);
    else toastError(result.error);
  };
  const consequences = "O link e o código que o cliente tem deixam de funcionar, e as sessões dele na loja terminam.";
  const create = () => act(accessCodeAt && { title: "Criar outro link de entrada?", description: `${consequences} Tens de lhe enviar o novo.`, confirmLabel: "Criar outro link" },
    () => createEntryLink(id, !!accessCodeAt), setEntry);
  const remove = () => act({ title: "Anular o link de entrada?", description: consequences, confirmLabel: "Anular link" },
    () => removeEntryLink(id), () => { setEntry(null); toast({ title: "Link anulado", color: "success" }); });
  const end = () => act({ title: "Terminar as sessões deste cliente?", description: "Pode voltar a entrar com o link ou com um código por WhatsApp. Os pedidos já feitos não mudam.", confirmLabel: "Terminar sessões" },
    () => endCustomerSessions(id), () => toast({ title: "Sessões terminadas", color: "success" }));

  return (
    <Card title="Entrada na loja" description="Com o link, o cliente entra em qualquer aparelho, sempre que precisar.">
      <div className={css.stack}>
        {entry && accessCodeAt ? <EntryLink entry={entry} /> : (
          <Text>{accessCodeAt ? `Link criado a ${when(accessCodeAt)}. O cliente encontra-o na conversa do WhatsApp; se o perdeu, cria outro.` : "Ainda não tem link de entrada."}</Text>
        )}
        <div className={css.row}>
          <Button icon="link" aria-disabled={busy} onClick={create}>{accessCodeAt ? "Criar outro link" : "Criar link de entrada"}</Button>
          {accessCodeAt && <Button variant="ghost" color="danger" aria-disabled={busy} onClick={remove}>Anular link</Button>}
        </div>
        <Text>{lastLoginAt
          ? `Entrou pela última vez a ${when(lastLoginAt)}. ${sessions ? `Sessão aberta em ${sessions} ${sessions === 1 ? "aparelho" : "aparelhos"}.` : "Sem sessões abertas."}`
          : "Nunca entrou na loja."}</Text>
        {sessions > 0 && <div><Button icon="logOut" aria-disabled={busy} onClick={end}>Terminar sessões</Button></div>}
      </div>
    </Card>
  );
}
