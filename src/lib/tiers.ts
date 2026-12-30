/* Tabelas de pacotes no admin: valores calculados e avisos. */
import { formatEuro } from "./format.ts";

export type Tier = { quantity: number; priceCents: number; active: boolean };
export type TierInfo = { unitCents: number; savingCents: number; savingPercent: number; warning: string | null };

/* Pela ordem recebida. A poupança compara com comprar uma a uma; o aviso, com o patamar ativo anterior. */
export function tierInfo(tiers: Tier[]): TierInfo[] {
  const single = tiers.find((t) => t.quantity === 1)?.priceCents ?? 0;
  return tiers.map((tier) => {
    const full = single * tier.quantity;
    const savingCents = full - tier.priceCents;
    const previous = tiers.filter((t) => t.active && t.quantity < tier.quantity).sort((a, b) => b.quantity - a.quantity)[0];
    // Multiplicação cruzada: sem arredondamentos.
    const worse = tier.active && previous && tier.priceCents * previous.quantity > previous.priceCents * tier.quantity;
    const unit = (t: Tier) => formatEuro(t.priceCents / t.quantity);
    return {
      unitCents: tier.priceCents / tier.quantity,
      savingCents,
      savingPercent: full > 0 ? Math.round((savingCents / full) * 100) : 0,
      warning: worse ? `${tier.quantity} unidades saem a ${unit(tier)} cada, mais caro do que comprar ${previous.quantity === 1 ? "à unidade" : previous.quantity} (${unit(previous)}).` : null,
    };
  });
}

/* Impressão digital de uma tabela, para perceber se outra pessoa a gravou entretanto. */
export const tiersVersion = (tiers: Tier[]) =>
  [...tiers].sort((a, b) => a.quantity - b.quantity).map((t) => `${t.quantity}:${t.priceCents}:${t.active ? 1 : 0}`).join(",");
