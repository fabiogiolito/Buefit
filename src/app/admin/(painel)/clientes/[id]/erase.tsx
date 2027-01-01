"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Banner, Button, Card, Field, Input, Modal, Text, toast } from "uizg";
import { formatEuro, orderNumber } from "@/lib/format";
import { run } from "../../components/save";
import { erase } from "../actions";
import css from "../clientes.module.css";

const WORD = "APAGAR";

type OrderRef = { id: number; reference: string };
const Orders = ({ orders }: { orders: OrderRef[] }) => <>{orders.map(({ id, reference }, i) => <span key={id}>{i > 0 && ", "}<Link href={`/admin/pedidos/${id}`} style={{ textDecoration: "underline" }}>{orderNumber(reference)}</Link></span>)}</>;

/* Não usa confirm() com requireText: a janela fica aberta enquanto apaga, mostra o erro do servidor e, com pedidos por entregar, só explica. */
export function EraseCustomer({ id, name, balanceCents, undelivered, unpaid }: { id: number; balanceCents: number; name: string; undelivered: OrderRef[]; unpaid: OrderRef[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const blocked = undelivered.length > 0;

  const close = () => { if (!busy) { setOpen(false); setTyped(""); setError(""); } };
  const submit = async () => {
    if (busy) return;
    if (typed.trim() !== WORD) return setError(`Escreve ${WORD} para confirmar.`);
    setBusy(true);
    const result = await run(() => erase(id, typed.trim()));
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setOpen(false);
    toast({ title: "Dados pessoais apagados", color: "success" });
    router.replace("/admin/clientes");
  };

  return (
    <Card title="Apagar dados pessoais" description="A pedido do cliente (RGPD). Os números das estatísticas não mudam.">
      <Button variant="ghost" color="danger" icon="trash" onClick={() => setOpen(true)}>Apagar dados pessoais</Button>
      <Modal open={open} preventClose={busy} onClose={close} hideClose title={blocked ? "Ainda não é possível apagar" : `Apagar os dados de ${name}?`} footer={
        <>
          <Button variant="ghost" onClick={close}>{blocked ? "Fechar" : "Cancelar"}</Button>
          {!blocked && <Button type="submit" form="apagar" variant="fill" color="danger" aria-disabled={busy}>{busy ? "A apagar…" : "Apagar para sempre"}</Button>}
        </>
      }>
        {blocked ? (
          <Text>Há pedidos por entregar, e sem morada não há entrega: <Orders orders={undelivered} />. Entrega-os ou cancela-os primeiro.</Text>
        ) : (
          <form id="apagar" noValidate className={css.stack} onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <Text><strong>Apaga-se:</strong> o registo do cliente, os que lhe foram juntos, as sessões e o link de entrada na loja, as notas internas e, em todos os pedidos, o nome, o telemóvel, a morada e as notas. Os links públicos dos pedidos deixam de funcionar.</Text>
            <Text><strong>Fica:</strong> o número, o dia, a zona, os itens, os valores, o método e os estados de cada pedido, e os movimentos de créditos sem cliente nem motivo.</Text>
            <Text><strong>Não se apaga aqui:</strong> as conversas do WhatsApp, os CSV já descarregados e as cópias de segurança.</Text>
            {balanceCents > 0 && <Banner color="warning" title={`Este cliente tem ${formatEuro(balanceCents)} em créditos, que se perdem.`} />}
            {unpaid.length > 0 && <Banner color="warning" title="Há pedidos entregues por cobrar" description={<>Depois de apagar, deixas de saber a quem os cobrar: <Orders orders={unpaid} />.</>} />}
            <Field label={`Escreve ${WORD} para confirmar. Não se pode desfazer.`} hint={error} error={!!error}>
              <Input value={typed} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => { setTyped(e.target.value); setError(""); }} />
            </Field>
          </form>
        )}
      </Modal>
    </Card>
  );
}
