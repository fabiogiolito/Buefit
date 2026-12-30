"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, confirm, Radio, toast } from "uizg";
import { formatEuro } from "@/lib/format";
import { run, toastError } from "../../../components/save";
import { merge } from "../../actions";
import css from "../../clientes.module.css";

export type Side = { id: number; name: string; company: string; discountPercent: number; phones: string[]; address: string; zone: string; notes: string; orders: number; balanceCents: number; hasCode: boolean };

const ordersMoved = (n: number) => (n === 0 ? "Nenhum pedido muda" : n === 1 ? "1 pedido muda" : `${n} pedidos mudam`);

export function MergeForm({ sides, back }: { sides: [Side, Side]; back: string }) {
  const router = useRouter();
  const [keepId, setKeepId] = useState(sides[0].id);
  const [busy, setBusy] = useState(false);
  const keep = sides.find((s) => s.id === keepId)!;
  const remove = sides.find((s) => s.id !== keepId)!;

  const submit = async () => {
    if (busy) return;
    const ok = await confirm({
      title: `Juntar em ${keep.name || keep.phones[0]}?`,
      description: `${ordersMoved(remove.orders)} para este registo${remove.balanceCents ? ` e os créditos somam-se: ${formatEuro(keep.balanceCents + remove.balanceCents)}` : ""}. As notas dos dois ficam guardadas e o número ${remove.phones[0]} continua a ser reconhecido.${keep.hasCode && remove.hasCode ? " O link de entrada que esse registo tinha deixa de funcionar." : ""}${keep.discountPercent !== remove.discountPercent ? ` O desconto passa a ser o deste registo: ${keep.discountPercent}%, em vez de ${remove.discountPercent}%.` : ""} Não se pode desfazer.`,
      confirmLabel: "Juntar", cancelLabel: "Cancelar", danger: true,
    });
    if (!ok) return;
    setBusy(true);
    const result = await run(() => merge(keep.id, remove.id));
    setBusy(false);
    if (!result.ok) return void toastError(result.error);
    toast({ title: "Registos juntos", color: "success" });
    router.replace(`/admin/clientes/${keep.id}`);
  };

  return (
    <form className={css.stack} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <fieldset className={css.pair}>
        <legend>Que registo fica? O outro só preenche o que lhe falta.</legend>
        {sides.map((side) => {
          const kept = side.id === keepId;
          const filled = (own: string, other: string) => own || (kept && other ? `${other} (vem do outro registo)` : "—");
          return (
            <div key={side.id} className={css.choice} data-kept={kept}>
              <Radio name="fica" checked={kept} onChange={() => setKeepId(side.id)} label={side.name || "Sem nome"} description={kept ? "Fica este registo" : "Passa para o outro"} />
              <dl>
                <div><dt>Nome</dt><dd>{filled(side.name, remove.name)}</dd></div>
                <div><dt>Empresa</dt><dd>{filled(side.company, remove.company)}</dd></div>
                <div><dt>Desconto</dt><dd>{side.discountPercent}%</dd></div>
                <div><dt>Telemóvel</dt><dd>{side.phones.join(", ")}</dd></div>
                <div><dt>Morada</dt><dd>{filled(side.address, remove.address)}</dd></div>
                <div><dt>Zona</dt><dd>{filled(side.zone, remove.zone)}</dd></div>
                <div><dt>Notas internas</dt><dd>{side.notes || "—"}</dd></div>
                <div><dt>Pedidos, incluindo arquivados</dt><dd>{side.orders}</dd></div>
                <div><dt>Créditos</dt><dd>{formatEuro(side.balanceCents)}{kept && remove.balanceCents > 0 && ` + ${formatEuro(remove.balanceCents)} do outro registo = ${formatEuro(side.balanceCents + remove.balanceCents)}`}</dd></div>
              </dl>
            </div>
          );
        })}
      </fieldset>
      <div className={css.row}>
        <Button type="submit" variant="fill" color="primary" aria-disabled={busy}>{busy ? "A juntar…" : "Juntar registos"}</Button>
        <Button variant="ghost" href={back}>Cancelar</Button>
      </div>
    </form>
  );
}
