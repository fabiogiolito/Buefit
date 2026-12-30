"use client";

import { Badge, Button, Checkbox, Text } from "uizg";
import type { DietInfo } from "@/lib/catalog";
import css from "./admin.module.css";

export type Diet = { key: string; name: string; type: "alergeneo" | "dieta"; active: boolean; archived: boolean };

export const noDiets: DietInfo = { violates: null, unreviewed: [] };
const reviewable = (value: DietInfo, diets: Diet[]) => diets.filter((d) => !d.archived && value.unreviewed.includes(d.key));

/* Estado numa linha, para as listas. */
export function DietBadge({ value, diets }: { value: DietInfo; diets: Diet[] }) {
  if (value.violates === null) return <Badge color="warning" variant="flat">Por classificar</Badge>;
  const pending = reviewable(value, diets).length;
  if (pending) return <Badge color="warning" variant="flat">{pending === 1 ? "1 dieta por rever" : `${pending} dietas por rever`}</Badge>;
  const names = diets.filter((d) => !d.archived && value.violates!.includes(d.key)).map((d) => d.name);
  return <Text size="sm" tone="muted">{names.length ? `Não é adequado para: ${names.join(", ")}` : "Adequado a todas as dietas"}</Text>;
}

/* "Por classificar" só acaba quando alguém escolhe uma dieta ou marca "Adequado a todas".
   Tirar a última escolha volta a "por classificar": nunca passa a adequado sem querer. */
export function DietPicker({ value, diets, onChange }: { value: DietInfo; diets: Diet[]; onChange: (value: DietInfo) => void }) {
  const shown = diets.filter((d) => !d.archived);
  const archived = diets.filter((d) => d.archived).map((d) => d.key); // não se veem aqui, por isso não ficam revistas
  const chosen = value.violates ?? [];
  const pending = reviewable(value, diets);
  const toggle = (key: string, on: boolean) => {
    const violates = on ? [...chosen, key] : chosen.filter((k) => k !== key);
    if (!violates.length && !value.unreviewed.length) return onChange(noDiets);
    onChange({ violates, unreviewed: value.violates === null ? archived : value.unreviewed.filter((k) => k !== key) });
  };
  return (
    <fieldset className={css.diets}>
      <legend>Não é adequado para:</legend>
      {value.violates === null && <div><Badge color="warning" variant="flat">Por classificar</Badge> <Text as="span" size="sm" tone="muted">No site não aparece como seguro para nenhuma dieta.</Text></div>}
      {(["alergeneo", "dieta"] as const).map((type) => shown.some((d) => d.type === type) && (
        <div key={type} className={css.tight} role="group" aria-label={type === "dieta" ? "Dietas especiais" : "Alergéneos"}>
          <Text size="label">{type === "dieta" ? "Dietas especiais" : "Alergéneos"}</Text>
          <div className={css.dietOptions}>
            {shown.filter((d) => d.type === type).map((d) => (
              <Checkbox key={d.key} label={d.name} description={value.violates !== null && value.unreviewed.includes(d.key) ? "Por rever" : undefined}
                checked={chosen.includes(d.key)} onChange={(e) => toggle(d.key, e.target.checked)} />
            ))}
          </div>
        </div>
      ))}
      {pending.length > 0 && value.violates !== null && (
        <div className={css.row}>
          <Text size="sm">Falta rever: {pending.map((d) => d.name).join(", ")}.</Text>
          <Button size="sm" onClick={() => onChange({ violates: chosen, unreviewed: value.unreviewed.filter((k) => archived.includes(k)) })}>As que faltam são adequadas</Button>
        </div>
      )}
      <Checkbox label="Adequado a todas" checked={value.violates !== null && !chosen.length && !pending.length}
        onChange={(e) => onChange(e.target.checked ? { violates: [], unreviewed: archived } : noDiets)} />
    </fieldset>
  );
}
