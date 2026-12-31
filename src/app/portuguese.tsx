"use client";

import { LocaleProvider } from "uizg";
import { ptPT } from "uizg/locales/pt-PT";

/* Os textos que os componentes do uizg trazem, em português. São 10 kB: a homepage não os carrega e dá os seus ao carrossel (home-carousel.tsx). */
export const Portuguese = ({ children }: { children: React.ReactNode }) => <LocaleProvider locale="pt-PT" labels={ptPT}>{children}</LocaleProvider>;
