"use client";

import { useEffect, useRef } from "react";
import { drawMarmita } from "../../../encomendar/marmita-svg";

const drawings = new Map<string, string>();
let marmita: { svg: SVGSVGElement; api: ReturnType<typeof drawMarmita> } | undefined;

/* Desenha a textura numa marmita fora da página e guarda só o compartimento do meio. */
function drawing(icon: string) {
  if (!drawings.has(icon)) {
    if (!marmita) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      marmita = { svg, api: drawMarmita(svg, () => {}) };
    }
    marmita.api.fill(1, icon);
    drawings.set(icon, marmita.svg.querySelector("#mFood")!.children[1].innerHTML);
  }
  return drawings.get(icon)!;
}

export function Texture({ icon, className }: { icon: string; className: string }) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => { svg.current!.innerHTML = drawing(icon); }, [icon]);
  return <svg ref={svg} aria-hidden viewBox="-32 -3 64 46.5" preserveAspectRatio="xMidYMid slice" className={className} />;
}
