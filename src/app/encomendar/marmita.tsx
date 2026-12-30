"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { drawMarmita } from "./marmita-svg";
import styles from "./encomendar.module.css";

/* fill: ingrediente no compartimento, ou null se estiver vazio. */
export type MarmitaSlot = { fill: { id: number; icon: string | null } | null; label: string; name: string };

export function Marmita({ slots, step, onSlot }: { slots: MarmitaSlot[]; step: number; onSlot: (slot: number) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const drawing = useRef<{ api: ReturnType<typeof drawMarmita>; filled: (number | null)[] }>(null);
  const press = useEffectEvent(onSlot);

  useEffect(() => {
    drawing.current = { api: drawMarmita(svg.current!, (slot) => press(slot)), filled: [] };
  }, []);

  useEffect(() => {
    const { api, filled } = drawing.current!;
    slots.forEach(({ fill, label, name }, i) => {
      api.label(i, label, name);
      if (filled[i] === (fill?.id ?? null)) return;
      filled[i] = fill?.id ?? null;
      if (fill) api.fill(i, fill.icon);
      else api.clear(i);
    });
    api.step(step);
  });

  return <svg ref={svg} viewBox="-250 -140 500 355" role="group" aria-label="A tua marmita. Escolhe um compartimento para o trocar ao calhas." className={styles.marmita} />;
}
