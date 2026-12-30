"use client";

import { useState } from "react";
import { Input } from "uizg";
import { parseEuro } from "@/lib/format";

const show = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2).replace(".", ","));

/* Preço em cêntimos, escrito como "7,60". null = vazio ou inválido (o servidor recusa e explica). */
export function PriceInput({ value, onChange, ...rest }: { value: number | null; onChange: (cents: number | null) => void } & Omit<React.ComponentProps<typeof Input>, "value" | "onChange">) {
  const [draft, setDraft] = useState<string | null>(null);
  // Se o valor mudou por fora (Descartar), o que estava escrito deixa de valer.
  const text = draft !== null && parseEuro(draft) === value ? draft : show(value);
  return (
    <Input
      {...rest}
      inputMode="decimal"
      autoComplete="off"
      append="€"
      value={text}
      onChange={(e) => { setDraft(e.target.value); onChange(parseEuro(e.target.value)); }}
      onBlur={() => { if (value !== null) setDraft(null); }}
    />
  );
}
