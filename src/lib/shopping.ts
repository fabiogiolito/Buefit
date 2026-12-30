/* Lista de compras: texto livre, sem catálogo. */

/* Um item por linha, sem linhas vazias nem espaços a mais. */
export const itemLines = (text: string) => text.split(/[\r\n]+/).map((line) => line.trim().replace(/\s+/g, " ")).filter(Boolean);

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/* Textos já usados que contêm todas as palavras escritas, sem ligar a acentos, menos os que já estão por comprar. */
export function suggestItems(typed: string, used: string[], toBuy: string[], max = 5): string[] {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  if (!words.length || itemLines(typed).length > 1) return [];
  const listed = new Set(toBuy.map(plain));
  return used.filter((text) => !listed.has(plain(text)) && words.every((word) => plain(text).includes(word))).slice(0, max);
}

/* Se já há um texto igual ao nome ou começado por ele: 'Arroz 5 kg' para 'Arroz', mas não 'Arrozinho'. */
export const isListed = (name: string, texts: string[]) =>
  texts.map(plain).some((text) => text.startsWith(plain(name)) && !/^[\p{L}\p{N}]/u.test(text.slice(plain(name).length)));
