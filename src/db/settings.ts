/* Definições do site guardadas na tabela `settings`, uma linha por chave.
   Estes são os valores iniciais (importados pelo seed) e a rede de segurança quando se acrescenta
   um campo novo a uma chave que já existe na base de dados. O que conta é o que está na base de dados:
   lê com getSettings() e grava com saveSettingsIfUnchanged(), de src/server. */

export const defaultSettings = {
  contacts: {
    whatsapp: "", // importado de data/mensagens.js
    instagramHandle: "@buefit_",
    instagramUrl: "https://www.instagram.com/buefit_/",
  },
  /* Marcadores disponíveis: {numero} {nome} {link} {data} {total} — ver fillTemplate().
     {total} é o que falta cobrar ou, se não faltar nada, o total menos os créditos.
     A mensagem do pedido (order) aceita também {itens} {dia} {zona}; {dia} e {data} são o mesmo.
     As de confirmação usam-se ao confirmar um pedido: `confirmed` se falta pagar alguma coisa, com {total}, e `confirmedPaid` se não, sem {total}.
     A de lembrete (reminder) aceita também {quando}: "hoje", "amanhã" ou "na quinta-feira, 14 de janeiro".
     É mostrada na página pública do pedido, por isso não tem morada nem telemóvel.
     A do link de entrada (login) só aceita {nome}, {link} e {codigo}. */
  messages: {
    order: "*Encomenda Bué FIT! {numero}*\n{link}\nPagamento: {pagamento}",
    confirmed: "Olá {nome}! O teu pedido {numero} está confirmado. Entregamos {data}. Total a pagar: {total}.\n{link}",
    confirmedPaid: "Olá {nome}! O teu pedido {numero} está confirmado e não falta pagar nada. Entregamos {data}.\n{link}",
    reminder: "Olá {nome}! A tua encomenda Bué FIT! {numero} chega {quando}.",
    login: "Olá {nome}! Este é o teu link para entrares na loja Bué FIT!:\n{link}\nGuarda esta mensagem: o link serve sempre que precisares. Se te pedirem o código de cliente, é {codigo}",
  },
  poke: {
    includedIngredients: 5,
    extraIngredientCents: 150,
  },
  /* Só para o admin: dias sem comprar a partir dos quais um cliente "deixou de comprar". */
  customers: {
    inactiveDays: 45,
  },
  /* Como se faz o pedido, e os códigos de entrada por WhatsApp, que têm um custo cada um. */
  login: {
    mode: "livre" as "livre" | "confirmar", // confirmar: pede o código antes de encomendar, se o envio estiver ligado (ver asksCode())
    dailyCodes: 200, // máximo por 24 horas, em toda a loja
    countries: ["351"], // indicativos para onde se envia
  },
  /* Avisos automáticos por WhatsApp. Os textos são os aprovados pela Meta, em src/lib/notices.ts. */
  notices: {
    confirmed: false, // "pedido confirmado", quando a equipa confirma
    onTheWay: false, // "pedido a caminho", no dia da entrega
  },
  homepage: {
    heroTitle: "Comida a sério, pronta para a tua semana.",
    heroLead: "Marmitas e poke bowls por encomenda, entregues em tua casa.",
    heroCta: "Encomendar agora",
    heroMenuCta: "Ver menu da semana",
    heroMedia: [ // três por coluna; as que estiverem vazias trocam-se por fotos da galeria
      "/images/galeria/04.jpg", "/images/galeria/13.mp4", "/images/galeria/02.jpg",
      "/images/galeria/05.mp4", "/images/galeria/10.jpg", "/images/galeria/06.jpg",
      "/images/galeria/01.jpg", "/images/galeria/11.jpg", "/images/galeria/12.jpg",
    ],
    productsTitle: "Escolhe o que te apetece",
    products: [ // sempre por esta ordem: menu da semana, poke bowls, monta a tua
      { title: "Menu da semana", cta: "Ver menu", imageUrl: "/images/galeria/12.jpg", imageAlt: "Marmita de arroz com brócolos e frango com molho cremoso" },
      { title: "Poke bowls", cta: "Montar poke", imageUrl: "/images/galeria/06.jpg", imageAlt: "Três poke bowls de salmão e frango com manga, abacate e edamame" },
      { title: "Monta a tua", cta: "Montar marmita", imageUrl: "/images/galeria/10.jpg", imageAlt: "Marmita com puré, cenoura e carne picada, ao lado do mesmo prato servido" },
    ],
    steps: [
      { title: "Escolhe", text: "Monta a tua encomenda no site." },
      { title: "Envia no WhatsApp", text: "Confirmamos contigo e combinamos a entrega." },
      { title: "Recebe em casa", text: "É só aquecer e aproveitar, sem cozinhar nem lavar tachos." },
    ],
    pricesTitle: "Preços e pacotes",
    pricesLead: "Encomenda para a semana, para a família ou para a equipa e paga menos por cada uma.",
    packsNote: "Preços do menu da semana.",
    pricesCta: "Encomendar",
    pricesPacksCta: "Ver todos os pacotes",
    storyTitle: "Take me away to better days.",
    storyText: "Menu novo todas as semanas, cozinhado por encomenda.",
    storyCta: "Quero a minha",
    storyVideoUrl: "/images/galeria/03.mp4",
    storyVideoAlt: "A escrever o menu da semana no quadro da cozinha",
    storyImageUrl: "/images/galeria/08.jpg",
    storyImageAlt: "Saco Bué FIT entregue à janela do carro",
    menuTitle: "Menu desta semana",
    menuCta: "Encomendar do menu",
    menuEmptyText: "O menu da semana será adicionado em breve", // também no separador do menu, na loja
    menuImageUrl: "/images/galeria/02.jpg",
    menuImageAlt: "Marmitas Bué FIT com frango, batata assada e esparguete com almôndegas",
    galleryText: "O nosso dia a dia, no Instagram.",
    galleryCta: "Seguir no Instagram",
    closingTitle: "Pronto para comer bem esta semana?",
    closingWhatsappCta: "Falar no WhatsApp",
  },
  /* Textos da página de encomenda */
  shop: {
    tagline: "Marmitas saudáveis · entregues em tua casa",
    weekLead: "Sugestões de marmitas, renovadas todas as semanas.",
    dessertsLead: "O toque final da tua encomenda.",
    packsLead: "Quantas mais marmitas, menor o preço por unidade. O desconto é aplicado automaticamente na encomenda.",
    packsNote: "Os pacotes contam marmitas do mesmo grupo e tamanho. Alguns ingredientes têm valor acrescido, essa diferença não é afetada pelo desconto.",
    emptyCart: "Escolhe os itens do menu e monta o teu pedido",
    confirmNote: "A confirmação do pedido é feita por WhatsApp. Informa as tuas restrições alimentares ao enviar o pedido.",
  },
  seo: {
    homeTitle: "Bué FIT! — Marmitas saudáveis, entregues em tua casa",
    shopTitle: "Bué FIT! — Encomendar",
    orderTitle: "Bué FIT! — O teu pedido",
    description: "Marmitas saudáveis por encomenda, entregues em tua casa. Menu renovado toda a semana.",
    shareImageUrl: "/images/og.jpg", // 1200×630
  },
};

export type Settings = typeof defaultSettings;

export const HERO_MEDIA = defaultSettings.homepage.heroMedia.length;

/* O que está gravado, com os valores iniciais do que lhe faltar. As listas gravadas com menos fotos no topo ganham lugares vazios, para se poderem preencher no admin. */
export function withDefaults(key: string, saved: object | undefined): object {
  const merged = { ...(defaultSettings as Record<string, object>)[key], ...saved } as { heroMedia?: string[] };
  if (key === "homepage" && merged.heroMedia) merged.heroMedia = Array.from({ length: Math.max(HERO_MEDIA, merged.heroMedia.length) }, (_, i) => merged.heroMedia![i] ?? "");
  return merged;
}
