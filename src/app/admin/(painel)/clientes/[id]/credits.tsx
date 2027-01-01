"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, Dropdown, EmptyState, ListItem, Text, toast } from "uizg";
import type { Movement } from "@/db/credits";
import { sourceLabels } from "@/lib/credits";
import { formatDate, formatDateTime } from "@/lib/dates";
import { euroInput, formatEuro, orderNumber, parseEuro } from "@/lib/format";
import { changeCredits } from "../actions";
import css from "../clientes.module.css";
import { CreditDrawer, noStart, type CreditStart, type Method } from "../credit-drawer";

type Props = { id: number; tradeCents: number; prepaidCents: number; movements: Movement[]; methods: Method[]; today: string };

export function Credits({ id, tradeCents, prepaidCents, movements, methods, today }: Props) {
  const [open, setOpen] = useState<{ kind: "atribuicao" | "retirada"; start: CreditStart } | null>(null);
  const last = movements.find((m) => m.kind === "atribuicao");
  const add = (start: CreditStart) => setOpen({ kind: "atribuicao", start });
  const adding = open?.kind === "atribuicao";
  return (
    <Card title="Créditos">
      <div className={css.stack}>
        <div>
          <Text size="sm" tone="muted">Saldo</Text>
          <Text size="title" weight="bold" numeric>{formatEuro(tradeCents + prepaidCents)}</Text>
          {tradeCents > 0 && prepaidCents > 0 && <Text size="sm" tone="muted">{formatEuro(tradeCents)} de troca ou oferta · {formatEuro(prepaidCents)} pagos antes</Text>}
        </div>
        <div className={css.row}>
          <Button icon="plus" onClick={() => add(noStart)}>Adicionar créditos</Button>
          {(last || tradeCents + prepaidCents > 0) && (
            <Dropdown icon="more" hideChevron variant="ghost" menuSize="md" triggerLabel="Mais opções de créditos">
              {last && <ListItem icon="refresh" label="Repetir último carregamento" onClick={() => add({ amount: euroInput(last.amountCents), source: last.source, methodId: methods.some((m) => m.id === last.methodId) ? String(last.methodId) : "" })} />}
              {tradeCents + prepaidCents > 0 && <ListItem icon="minus" label="Retirar créditos" onClick={() => setOpen({ kind: "retirada", start: { ...noStart, source: !prepaidCents ? "troca" : !tradeCents ? "pago_antes" : "" } })} />}
            </Dropdown>
          )}
        </div>
        {!movements.length && <EmptyState size="sm" icon="coins" title="Ainda sem movimentos" description="Os créditos adicionados, usados ou devolvidos ficam aqui registados." />}
        <ol className={css.history}>
          {movements.map((m) => (
            <li key={m.id}>
              <div className={css.row}>
                <Text as="span" weight="medium">
                  {m.reference === null ? (m.kind === "atribuicao" ? "Atribuídos" : "Retirados")
                    : <>{m.kind === "desconto" ? "Usados no pedido " : "Devolvidos do pedido "}<Link href={`/admin/pedidos/${m.orderId}`}>{orderNumber(m.reference)}</Link></>}
                </Text>
                <Text as="span" numeric weight="bold" className={css.total}>{m.amountCents > 0 ? "+" : "−"}{formatEuro(Math.abs(m.amountCents))}</Text>
              </div>
              <Text size="sm" tone="muted">{formatDateTime(m.at)} · {m.by ?? "Sem autor"} · {sourceLabels[m.source]}{m.method && `, ${m.method}, recebido a ${formatDate(m.receivedOn!, "numeric")}`}</Text>
              {m.note && <Text size="sm" className={css.notes}>{m.note}</Text>}
            </li>
          ))}
        </ol>
      </div>
      {open && (
        <CreditDrawer title={adding ? "Adicionar créditos" : "Retirar créditos"} saveLabel={adding ? "Adicionar" : "Retirar"} start={open.start} methods={methods} today={today}
          balances={adding ? undefined : { troca: tradeCents, pago_antes: prepaidCents }} onClose={() => setOpen(null)}
          onSave={async (form) => {
            const result = await changeCredits(id, open.kind, form);
            if (result.ok) toast({ title: `${formatEuro(parseEuro(form.amount) ?? 0)} ${adding ? "adicionados ao saldo" : "retirados do saldo"}`, color: "success" });
            return result;
          }} />
      )}
    </Card>
  );
}
