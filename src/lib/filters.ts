/* Os filtros de uma lista do admin, como dados: a barra mostra-os e a página usa-os para saber o que está ativo. */
import type { IconName } from "uizg";

export type FilterField = {
  key: string;
  label: string;
  icon: IconName;
  value: string | null; // null: inativo
  options?: { value: string; label: string }[]; // sem opções nem texto é um filtro de sim ou não
  text?: string; // o valor por extenso, quando não vem das opções (datas)
};

/* 'Zona: Centro' · 'Entrega: até 3 de janeiro' · 'Com créditos'. Um valor que já não está nas opções é 'desconhecida'. */
export function filterText({ label, value, options, text }: FilterField): string {
  const shown = text ?? (options && (options.find((o) => o.value === value)?.label ?? "desconhecida"));
  return shown ? `${label}: ${shown}` : label;
}

export const hasFilters = (search: string, fields: FilterField[]) => !!search || fields.some((f) => f.value !== null);

const lower = (text: string) => text[0].toLowerCase() + text.slice(1);

/* 'Procuraste “ana” com Pagamento: Pago e Zona: Centro.' Sem texto: 'Filtros: pagamento Pago e zona Centro.' */
export function describeFilters(search: string, fields: FilterField[]): string {
  const active = fields.filter((f) => f.value !== null).map((f) => {
    const text = filterText(f);
    if (!search) return lower(text.replace(": ", " "));
    return text === f.label ? lower(text) : text; // sim ou não, a meio da frase
  });
  const list = active.length > 1 ? `${active.slice(0, -1).join(", ")} e ${active.at(-1)}` : active.join();
  if (!search) return `Filtros: ${list}.`;
  return `Procuraste “${search}”${list && (list.startsWith("com ") ? ` ${list}` : ` com ${list}`)}.`;
}
