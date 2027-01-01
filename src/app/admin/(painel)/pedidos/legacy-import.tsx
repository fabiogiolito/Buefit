"use client";

import { useState, useTransition } from "react";
import { Banner, Button, Collapsible, Field, Input } from "uizg";
import { formatEuro } from "@/lib/format";
import { readLegacy, type LegacyRead } from "./actions";
import { attempt } from "../attempt";
import styles from "./pedidos.module.css";

/* Pré-preenche itens e zona a partir de um pedido do site antigo; o cliente e o dia ficam por completar. */
export function LegacyImport({ onImport, totalCents }: { onImport: (read: LegacyRead) => void; totalCents: number }) {
  const [input, setInput] = useState("");
  const [read, setRead] = useState<LegacyRead | null>(null);
  const [pending, startTransition] = useTransition();
  const run = () => input.trim() && !pending && startTransition(async () => {
    const result = await attempt(() => readLegacy(input));
    if (!result) return;
    setRead(result);
    if (result.lines.length) onImport(result);
  });

  const failed = read && !read.lines.length;
  return (
    <Collapsible variant="panel" title="Importar um pedido antigo" description="Mantém os preços que o cliente viu.">
      <div className={styles.stack}>
        <div className={styles.importRow}>
          <Field label="Link ou código BF-">
            <Input value={input} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); run(); } }} />
          </Field>
          <Button aria-disabled={pending} onClick={run}>{pending ? "A ler…" : "Importar"}</Button>
        </div>
        {read && !failed && (
          <Banner color="success" title={`${read.lines.length} ${read.lines.length === 1 ? "linha importada" : "linhas importadas"}`}
            description={`Total original: ${formatEuro(read.originalTotalCents)}. Total calculado agora: ${formatEuro(totalCents)}.`} />
        )}
        {read && (failed || read.problems.length > 0) && (
          <Banner color={failed ? "danger" : "warning"} title={failed ? "Não foi possível importar nada" : "Houve partes do código que não se perceberam"} description={read.problems.join(" ")} />
        )}
        {read?.repeatedWeek && !failed && (
          <Banner color="warning" title="Os pratos podem não corresponder ao que o cliente escolheu"
            description={`O menu da semana ${read.repeatedWeek} foi atualizado com a mesma chave. Confirma os pratos com o cliente antes de criar o pedido.`} />
        )}
      </div>
    </Collapsible>
  );
}
