"use client";

import { Checkbox, Popover, Text } from "uizg";
import { dietConflicts, type ShopData } from "@/lib/cart";
import { dietChoice } from "./store";
import styles from "./encomendar.module.css";

type Diets = ShopData["diets"];
const inline = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
export const dietNames = (keys: string[], diets: Diets) => diets.filter((d) => keys.includes(d.key)).map((d) => inline(d.name)).join(", ");

/* As restrições alimentares só se escolhem, e só contam, em "Monta a tua".
   Restrições escolhidas que ainda existem. */
export const useDiets = (diets: Diets) => {
  const saved = dietChoice.use();
  return diets.filter((d) => saved.includes(d.key)).map((d) => d.key);
};

export function DietFilter({ diets, active }: { diets: Diets; active: string[] }) {
  if (!diets.length) return null;
  const label = active.length === 0 ? "Restrições alimentares" : active.length === 1 ? diets.find((d) => d.key === active[0])!.name : `${active.length} restrições escolhidas`;
  return (
    <Popover
      label={label}
      icon="slidersHorizontal"
      color={active.length ? "primary" : "default"}
      variant={active.length ? "flat" : "default"}
      panelLabel="Restrições alimentares"
      width={300}
      content={
        <div className={styles.diets}>
          {([["alergeneo", "Alergéneos"], ["dieta", "Dietas especiais"]] as const).map(([type, title]) => {
            const options = diets.filter((d) => d.type === type);
            return options.length > 0 && (
              <fieldset key={type}>
                <Text as="legend" size="sm" weight="bold">{title}</Text>
                {options.map((d) => (
                  <Checkbox key={d.key} label={d.name} checked={active.includes(d.key)}
                    onChange={(e) => dietChoice.set(e.target.checked ? [...active, d.key] : active.filter((key) => key !== d.key))} />
                ))}
              </fieldset>
            );
          })}
        </div>
      }
    />
  );
}

/* Diz se um item choca com o filtro. Por classificar é sempre visível: nunca pode parecer seguro. */
export function DietNote({ violates, active, diets }: { violates: string[] | null; active: string[]; diets: Diets }) {
  const conflicts = dietConflicts(violates, active);
  if (conflicts === null) return <small className={styles.unknown}> sem informação de alergéneos</small>;
  return conflicts.length > 0 && <span className="visually-hidden"> (não compatível com: {dietNames(conflicts, diets)})</span>;
}

/* Classe para esbater: tudo o que não é comprovadamente compatível. */
export const fadedClass = (violates: string[] | null, active: string[]) => (dietConflicts(violates, active)?.length ? styles.faded : undefined);
