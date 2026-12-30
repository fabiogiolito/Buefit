/* O endereço que pode ir para as estatísticas de visitas; null = não contar. Tira o que é privado: o admin, o link de um pedido,
   os códigos dos links antigos (?c=) e o código de cliente, que vai depois do #. */
export function publicUrl(address: string): string | null {
  const { origin, pathname } = new URL(address);
  if (/^\/admin(\/|$)/.test(pathname)) return null;
  return origin + pathname.replace(/^\/pedido\/[^/]+.*/, "/pedido/[token]");
}
