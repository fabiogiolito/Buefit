/* Regras do catálogo partilhadas entre a loja e o admin. */

/* violates: null = por classificar. unreviewed: dietas por rever num item já classificado. */
export type DietInfo = { violates: string[] | null; unreviewed: string[] };

/* Para a loja: o que está por rever conta como não respeitado, para nunca aparecer como seguro. */
export function safeDiets<T extends DietInfo>(item: T): T {
  return item.violates && item.unreviewed.length ? { ...item, violates: [...new Set([...item.violates, ...item.unreviewed])] } : item;
}

/* As dietas por rever que ainda contam (não arquivadas), e se falta classificar ou rever alguma coisa no item. */
export const toReview = <D extends { key: string; archived: boolean }>(item: DietInfo, diets: D[]) => diets.filter((d) => !d.archived && item.unreviewed.includes(d.key));
export const needsReview = (item: DietInfo, diets: { key: string; archived: boolean }[]) => item.violates === null || toReview(item, diets).length > 0;

export const isPending = (item: DietInfo, diet: string) => item.violates === null || item.unreviewed.includes(diet);

/* Responde só a uma dieta; as outras ficam como estavam (por classificar continua por rever em todas as outras). */
export function answerDiet(item: DietInfo, diet: string, suitable: boolean, allDiets: string[]): DietInfo {
  const unreviewed = (item.violates === null ? allDiets : item.unreviewed).filter((key) => key !== diet);
  const others = (item.violates ?? []).filter((key) => key !== diet);
  return { violates: suitable ? others : [...others, diet], unreviewed };
}

/* Próximo código nunca usado ('B34'). `codes` tem de incluir os arquivados. */
export function nextCode(prefix: string, codes: (string | null)[]): string {
  const numbers = codes.map((code) => (code?.startsWith(prefix) ? Number(code.slice(prefix.length)) : 0)).filter(Number.isInteger);
  return `${prefix}${Math.max(0, ...numbers) + 1}`;
}

/* 'Sem glúten' → 'sem-gluten', sem repetir os que já existem */
export function uniqueSlug(name: string, taken: string[]): string {
  const base = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item";
  let slug = base;
  for (let n = 2; taken.includes(slug); n++) slug = `${base}-${n}`;
  return slug;
}

export const isVideo = (url: string) => /\.(mp4|webm|mov)$/i.test(url);

/* Erro a mostrar, ou null se o endereço puder ser usado no site. */
export function mediaError(url: string): string | null {
  if (/^https?:\/\/(www\.)?instagram\.com\//i.test(url)) return "Isto é o link de uma publicação do Instagram, não uma imagem. Guarda a foto e usa o ficheiro.";
  if (/^\/images\/[^\\]+$/.test(url) && !url.includes("..")) return null;
  return isHttps(url) ? null : "Usa um caminho começado por /images/ ou um endereço https://.";
}

export function isHttps(url: string): boolean {
  return /^https:\/\/[^\s]+$/.test(url) && URL.canParse(url);
}

export const MAX_IMAGE_MB = 15;
export const MAX_VIDEO_MB = 50;

/* Imagens que o next/image pode otimizar: as do site e as enviadas no admin (ver remotePatterns em next.config.ts). */
export const canOptimize = (url: string) => url.startsWith("/") || /^https:\/\/[\w-]+\.public\.blob\.vercel-storage\.com\//.test(url);
