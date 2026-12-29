import "server-only";
import { updateTag } from "next/cache";

/* Uma tag por área editável. As leituras marcam-se com cacheTag(tags.x) e quem grava chama publish("x"). */
export const tags = {
  catalogo: "catalogo", // categorias, preços, tamanhos, ingredientes, pokes, produtos, dietas
  menu: "menu", // menus da semana
  loja: "loja", // zonas e métodos de pagamento
  site: "site", // definições e galeria
} as const;

/* Chamar numa server action, depois de gravar: o site mostra a alteração no pedido seguinte. */
export function publish(...areas: (keyof typeof tags)[]) {
  for (const area of areas) updateTag(tags[area]);
}
