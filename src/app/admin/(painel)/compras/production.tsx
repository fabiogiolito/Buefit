"use client";

import { useState } from "react";
import { Badge, Button, Collapsible, Text } from "uizg";
import type { Production, ProductionLine } from "@/lib/kitchen";
import { isListed } from "@/lib/shopping";
import styles from "./compras.module.css";

const orders = ({ confirmed, waiting }: Production) => [`${confirmed} ${confirmed === 1 ? "pedido confirmado" : "pedidos confirmados"}`, waiting > 0 && `${waiting} por confirmar`].filter(Boolean).join(", ");

/* '18 doses (10 M, 8 L)', com os tamanhos pela ordem do catálogo; um que já lá não esteja vai para o fim. */
function doses({ confirmed, bySize }: ProductionLine, sizes: string[]) {
  const rank = (code: string) => sizes.indexOf(code) + 1 || Infinity;
  const parts = Object.keys(bySize).sort((a, b) => rank(a) - rank(b)).map((code) => `${bySize[code]} ${code}`);
  return `${confirmed} ${confirmed === 1 ? "dose" : "doses"}${parts.length ? ` (${parts.join(", ")})` : ""}`;
}

/* O que a cozinha vai fazer nesta entrega, para ajudar a escrever a lista. Junta só o nome: a quantidade a comprar é a equipa que a sabe.
   `listed` são os textos por comprar desta entrega. */
export function ProductionSection({ production, sizes, listed, defaultOpen, onAdd }: {
  production: Production; sizes: string[]; listed: string[]; defaultOpen: boolean; onAdd: (name: string) => Promise<void>;
}) {
  return (
    <section aria-label="Para produzir">
      <Collapsible variant="panel" title="Para produzir" description={orders(production)} defaultOpen={defaultOpen}>
        <div className={styles.section}>
          <Text size="sm" tone="muted">Doses, não quilos. Os pratos da semana não têm os ingredientes discriminados.</Text>
          {production.groups.map((group) => (
            <div key={group.name} className={styles.group}>
              <h3>{group.name}</h3>
              <ul className={styles.production}>
                {group.lines.map((line) => <Line key={line.name} line={line} sizes={sizes} listed={isListed(line.name, listed)} onAdd={onAdd} />)}
              </ul>
            </div>
          ))}
        </div>
      </Collapsible>
    </section>
  );
}

function Line({ line, sizes, listed, onAdd }: { line: ProductionLine; sizes: string[]; listed: boolean; onAdd: (name: string) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const add = async () => {
    if (saving) return;
    setSaving(true);
    await onAdd(line.name);
    setSaving(false);
  };
  return (
    <li>
      <div>
        <Text>{line.name}{line.confirmed > 0 && ` · ${doses(line, sizes)}`}</Text>
        {line.waiting > 0 && <Text size="sm" tone="muted">{line.confirmed > 0 && "mais "}{line.waiting} por confirmar</Text>}
      </div>
      {listed && <Badge variant="flat" color="success" icon="check">Na lista</Badge>}
      <Button variant="ghost" icon="plus" aria-label={`Juntar ${line.name} à lista`} aria-disabled={saving} onClick={add} />
    </li>
  );
}
