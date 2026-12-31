/* Nome, sítio e tamanho sugerido de cada texto do site, pela ordem da homepage.
   Um texto novo em src/db/settings.ts que falte aqui aparece em "Outros textos". */
import { HERO_MEDIA } from "@/db/settings";

export type FieldInfo = { path: string; label: string; hint?: string; max?: number; long?: boolean; optional?: boolean };
export type FieldSection = { title: string; fields: FieldInfo[] };

const h = (path: string, label: string, rest: Omit<FieldInfo, "path" | "label"> = {}): FieldInfo => ({ path: `homepage.${path}`, label, ...rest });
const productNames = ["Menu da semana", "Poke bowls", "Monta a tua"];
const PHOTO_ALT = "Descreve o que se vê, para quem não vê a imagem.";

export const sections: FieldSection[] = [
  { title: "Apresentação", fields: [
    h("heroTitle", "Título principal", { hint: "A frase grande no topo da página.", max: 60 }),
    h("heroLead", "Frase por baixo do título", { max: 120, long: true }),
    h("heroCta", "Botão de encomendar", { hint: "Aparece no topo e no fecho da página.", max: 25 }),
    h("heroMenuCta", "Botão do menu", { max: 25 }),
    ...Array.from({ length: HERO_MEDIA }, (_, i) => h(`heroMedia.${i}`, `Coluna ${Math.floor(i / 3) + 1}, foto ou vídeo ${(i % 3) + 1}`, { hint: i === 0 ? "É a primeira a aparecer: usa uma foto, e não um vídeo." : "Se ficar vazio, usa uma da galeria.", optional: i > 0 })),
  ] },
  { title: "Produtos", fields: [
    h("productsTitle", "Título da secção", { max: 50 }),
    ...productNames.flatMap((name, i) => [
      h(`products.${i}.title`, `${name}: título`, { max: 30 }),
      h(`products.${i}.cta`, `${name}: texto do link`, { max: 25 }),
      h(`products.${i}.imageUrl`, `${name}: foto ou vídeo`), h(`products.${i}.imageAlt`, `${name}: descrição da foto`, { hint: PHOTO_ALT, max: 120 }),
    ]),
  ] },
  { title: "Como funciona", fields: [0, 1, 2].flatMap((i) => [h(`steps.${i}.title`, `Passo ${i + 1}: título`, { max: 30 }), h(`steps.${i}.text`, `Passo ${i + 1}: texto`, { max: 90 })]) },
  { title: "Preços", fields: [
    h("pricesTitle", "Título da secção", { max: 40 }), h("pricesLead", "Texto por baixo do título", { max: 140, long: true }),
    h("pricesCta", "Botão de encomendar", { max: 25 }), h("pricesPacksCta", "Botão dos pacotes", { max: 30 }),
    h("packsNote", "Nota por baixo dos pacotes", { hint: "Uma frase curta. O tamanho das marmitas aparece antes.", max: 50, optional: true }),
  ] },
  { title: "Marca", fields: [
    h("storyTitle", "Título", { max: 50 }), h("storyText", "Texto", { max: 120, long: true }), h("storyCta", "Botão", { max: 25 }),
    h("storyVideoUrl", "Vídeo ou foto da esquerda", { hint: "Se o mesmo vídeo estiver na galeria, usa a capa de lá." }), h("storyVideoAlt", "Descrição do vídeo", { hint: PHOTO_ALT, max: 120 }),
    h("storyImageUrl", "Foto da direita"), h("storyImageAlt", "Descrição da foto", { hint: PHOTO_ALT, max: 120 }),
  ] },
  { title: "Menu", fields: [
    h("menuTitle", "Título da secção", { hint: "Os pratos vêm do menu da semana.", max: 40 }), h("menuCta", "Botão", { max: 30 }),
    h("menuEmptyText", "Texto quando não há menu", { hint: "Aparece também na página de encomenda.", max: 80, optional: true }),
    h("menuImageUrl", "Foto"), h("menuImageAlt", "Descrição da foto", { hint: PHOTO_ALT, max: 120 }),
  ] },
  { title: "Galeria e Instagram", fields: [
    { path: "contacts.instagramHandle", label: "Nome no Instagram", hint: "É o título da secção.", max: 30 },
    { path: "contacts.instagramUrl", label: "Endereço do Instagram", hint: "Para onde vão as fotos sem link próprio." },
    h("galleryText", "Frase da galeria", { max: 80 }), h("galleryCta", "Botão", { max: 30 }),
  ] },
  { title: "Fecho", fields: [h("closingTitle", "Título", { hint: "A última secção da página.", max: 60 }), h("closingWhatsappCta", "Botão do WhatsApp", { max: 25 })] },
  { title: "Página de encomenda", fields: [
    { path: "shop.tagline", label: "Frase do topo", max: 60 }, { path: "shop.weekLead", label: "Menu da semana: introdução", max: 120 },
    { path: "shop.dessertsLead", label: "Sobremesas: introdução", max: 120 }, { path: "shop.packsLead", label: "Pacotes: introdução", max: 160, long: true },
    { path: "shop.packsNote", label: "Pacotes: nota", max: 200, long: true }, { path: "shop.emptyCart", label: "Carrinho vazio", max: 80 },
    { path: "shop.confirmNote", label: "Nota antes de enviar", hint: "Por baixo do botão de confirmar o pedido.", max: 160, long: true },
  ] },
];

export const seoFields: FieldInfo[] = [
  { path: "seo.homeTitle", label: "Título da página inicial", hint: "Aparece no Google e no separador do browser.", max: 60 },
  { path: "seo.description", label: "Descrição", hint: "O texto por baixo do título no Google e no cartão de partilha.", max: 160, long: true },
  { path: "seo.shareImageUrl", label: "Imagem de partilha", hint: "1200 × 630 píxeis." },
  { path: "seo.shopTitle", label: "Título da página de encomenda", max: 60 },
  { path: "seo.orderTitle", label: "Título da página do pedido", max: 60 },
];

const known = new Map([...sections.flatMap((s) => s.fields), ...seoFields].map((f) => [f.path, f]));
export const isOptional = (path: string) => known.get(path)?.optional === true;
export const isMediaPath = (path: string) => path !== "contacts.instagramUrl" && (/Url$/.test(path) || path.startsWith("homepage.heroMedia."));
/* Editam-se em Loja, ou não aparecem no site: as fotos do topo a mais, as descrições dos produtos e a nota da tabela de preços antiga. */
export const notHere = (path: string) => path === "contacts.whatsapp" || /^(messages|poke)\./.test(path) || Number(path.match(/^homepage\.heroMedia\.(\d+)$/)?.[1]) >= HERO_MEDIA || /^homepage\.(products\.\d+\.text|pricesNote)$/.test(path);

/* O que existe na base de dados e não tem descrição acima. */
export const otherFields = (paths: string[]): FieldInfo[] => paths.filter((p) => !known.has(p) && !notHere(p)).map((path) => ({ path, label: path, long: true }));
