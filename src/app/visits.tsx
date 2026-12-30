"use client";

import { Analytics } from "@vercel/analytics/next";
import { publicUrl } from "@/lib/visits";

/* Visitas ao site (Vercel Analytics). Só conta em produção; em desenvolvimento escreve na consola do browser. */
export function Visits() {
  return <Analytics beforeSend={(event) => {
    const url = publicUrl(event.url);
    return url ? { ...event, url } : null;
  }} />;
}
