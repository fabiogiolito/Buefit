/* Esquema da base de dados. Dinheiro sempre em cêntimos inteiros (…Cents).
   As chaves estrangeiras para o catálogo não têm `on delete`: o Postgres recusa apagar
   o que já foi usado num pedido. Itens usados arquivam-se com `active = false`. */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn, boolean, check, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, smallint, text, time, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { randomReference } from "./codes.ts";

const id = () => integer().primaryKey().generatedAlwaysAsIdentity();
const at = () => timestamp({ withTimezone: true });
const createdAt = () => at().notNull().defaultNow();
const updatedAt = () => at().notNull().defaultNow().$onUpdate(() => new Date());
const position = () => integer().notNull().default(0);
const active = () => boolean().notNull().default(true);
/* Código do ficheiro antigo ('B12', 'K1', 'E3'…): serve para ler links antigos e para a importação. */
const legacyCode = () => text();
/* Chaves de `diets` que o item NÃO respeita. `[]` = respeita todas. `null` = por classificar:
   a loja nunca pode apresentar um item por classificar como seguro para uma restrição. */
const violates = () => text().array();
/* Dietas criadas depois de o item ter sido classificado e que ainda ninguém reviu. Só interessa quando
   `violates` não é null. Um item nunca é seguro para uma dieta que esteja aqui (ver safeDiets em src/lib/catalog.ts). */
const unreviewed = () => text().array().notNull().default(sql`'{}'::text[]`);
/* Ativo: active. Escondido: !active. Arquivado: !active e com data; só aparece no filtro "Arquivados" do admin. */
const archivedAt = () => at();

/* ---------- Equipa ---------- */

export const users = pgTable("users", {
  id: id(),
  email: text().notNull().unique(), // sempre em minúsculas
  name: text().notNull(),
  passwordHash: text().notNull(),
  active: active(),
  lastLoginAt: at(),
  createdAt: createdAt(),
}, (t) => [check("users_email_lower", sql`${t.email} = lower(${t.email})`)]);

export const sessions = pgTable("sessions", {
  tokenHash: text().primaryKey(), // sha256 do token que está no cookie
  userId: integer().notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: at().notNull(),
  createdAt: createdAt(),
}, (t) => [index().on(t.userId)]);

/* Tentativas de login falhadas (as que acertam apagam-se). */
export const loginAttempts = pgTable("login_attempts", {
  id: id(),
  email: text().notNull(),
  ip: text().notNull(),
  createdAt: createdAt(),
}, (t) => [index().on(t.createdAt)]);

/* ---------- Catálogo ---------- */

export const diets = pgTable("diets", {
  key: text().primaryKey(), // 'gluten', 'vegan'… usada em `violates`; nunca muda
  name: text().notNull(), // 'Sem glúten'
  type: text({ enum: ["alergeneo", "dieta"] }).notNull(),
  position: position(),
  active: active(),
  archivedAt: archivedAt(),
});

export const mealSizes = pgTable("meal_sizes", {
  id: id(),
  code: text().notNull().unique(), // 'M', é o que se mostra
  weightGrams: integer(),
  position: position(),
  active: active(),
  archivedAt: archivedAt(),
});

/* Grupos da loja, que são também os grupos de preços/pacotes.
   semanal, propria e poke existem uma vez; as categorias que a equipa cria são 'simples'. */
export const categoryKind = pgEnum("category_kind", ["semanal", "propria", "poke", "simples"]);
export const categories = pgTable("categories", {
  id: id(),
  slug: text().notNull().unique(),
  kind: categoryKind().notNull(),
  name: text().notNull(), // 'Sobremesas'
  description: text(),
  /* true: os itens vêm do menu da semana (sopas, sumos); false: vêm de `products` */
  weekly: boolean().notNull().default(false),
  position: position(),
  active: active(),
  archivedAt: archivedAt(),
}, (t) => [uniqueIndex("categories_single_kind").on(t.kind).where(sql`${t.kind} <> 'simples'`)]);

/* Preço por quantidade. quantity = 1 é o preço unitário e tem de existir para o grupo se vender;
   as outras são pacotes de valor fechado. sizeId só nas marmitas. */
export const priceTiers = pgTable("price_tiers", {
  id: id(),
  categoryId: integer().notNull().references(() => categories.id),
  sizeId: integer().references(() => mealSizes.id),
  quantity: integer().notNull(),
  priceCents: integer().notNull(),
  active: active(),
}, (t) => [
  uniqueIndex("price_tiers_sized").on(t.categoryId, t.sizeId, t.quantity).where(sql`${t.sizeId} is not null`),
  uniqueIndex("price_tiers_unsized").on(t.categoryId, t.quantity).where(sql`${t.sizeId} is null`),
  check("price_tiers_valid", sql`${t.quantity} >= 1 and ${t.priceCents} >= 0`),
]);

/* Marmita personalizada: categorias (Base, Acompanhamento, Proteína), grupos (Arrozes, Purés…) e ingredientes. */
export const ingredientCategories = pgTable("ingredient_categories", {
  id: id(),
  code: text().notNull().unique(), // 'B', 'A', 'P'
  name: text().notNull(),
  position: position(),
  active: active(),
});

export const ingredientGroups = pgTable("ingredient_groups", {
  id: id(),
  categoryId: integer().notNull().references(() => ingredientCategories.id),
  name: text().notNull(),
  position: position(),
}, (t) => [uniqueIndex().on(t.categoryId, t.name)]);

export const ingredients = pgTable("ingredients", {
  id: id(),
  categoryId: integer().notNull().references(() => ingredientCategories.id),
  groupId: integer().references(() => ingredientGroups.id),
  legacyCode: legacyCode().unique(),
  name: text().notNull(),
  extraCents: integer().notNull().default(0),
  icon: text(), // textura da ilustração, ex. 'f-rice'
  color: text(), // '#RRGGBB'
  violates: violates(),
  unreviewed: unreviewed(),
  position: position(),
  active: active(),
  archivedAt: archivedAt(),
});

export const pokeOptionKind = pgEnum("poke_option_kind", ["tipo", "base", "ingrediente"]);
export const pokeOptions = pgTable("poke_options", {
  id: id(),
  kind: pokeOptionKind().notNull(),
  legacyCode: legacyCode(), // 'K1' tipo, 'B1' base, 'I1' ingrediente
  name: text().notNull(),
  extraCents: integer().notNull().default(0),
  color: text(),
  violates: violates(),
  unreviewed: unreviewed(),
  position: position(),
  active: active(),
  archivedAt: archivedAt(),
}, (t) => [uniqueIndex().on(t.kind, t.legacyCode)]);

/* Produtos fixos das categorias simples. Preço = preço unitário da categoria + extra. */
export const products = pgTable("products", {
  id: id(),
  categoryId: integer().notNull().references(() => categories.id),
  legacyCode: legacyCode().unique(), // 'D1'
  name: text().notNull(),
  description: text(),
  imageUrl: text(),
  extraCents: integer().notNull().default(0),
  violates: violates(),
  unreviewed: unreviewed(),
  position: position(),
  active: active(),
  archivedAt: archivedAt(),
}, (t) => [index().on(t.categoryId)]);

/* ---------- Menu da semana ---------- */

export const weeklyMenus = pgTable("weekly_menus", {
  id: id(),
  year: smallint().notNull(), // ano ISO
  week: smallint().notNull(), // semana ISO
  startsOn: date().notNull(), // primeiro e último dia de entrega: os pratos só se entregam entre eles
  endsOn: date().notNull(),
  ordersFrom: at().notNull(), // aceita encomendas a partir daqui; o que está no site decide-se em activeMenu(), em src/lib/menu.ts
  ordersFromEdited: boolean().notNull().default(false), // false: valor proposto, acompanha uma mudança de startsOn no admin
  status: text({ enum: ["rascunho", "publicado"] }).notNull().default("rascunho"),
  legacyKey: text(), // chave escrita em semanas.js, que pode estar errada e repetida
  publishedAt: at(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  /* Há também a restrição weekly_menus_no_overlap, escrita à mão na migração porque o Drizzle não a sabe
     descrever: dois menus publicados nunca têm dias em comum. */
}, (t) => [
  uniqueIndex().on(t.year, t.week),
  check("weekly_menus_week", sql`${t.week} between 1 and 53`),
  check("weekly_menus_period", sql`${t.endsOn} >= ${t.startsOn}`),
  check("weekly_menus_orders_from", sql`(${t.ordersFrom} at time zone 'Europe/Lisbon')::date <= ${t.endsOn}`),
]);

export const weeklyMenuItems = pgTable("weekly_menu_items", {
  id: id(),
  menuId: integer().notNull().references(() => weeklyMenus.id, { onDelete: "cascade" }),
  categoryId: integer().notNull().references(() => categories.id), // semanal, sopas, sumos…
  legacyCode: legacyCode(), // 'S4', 'Z1', 'U1' dentro do menu
  name: text().notNull(),
  extraCents: integer().notNull().default(0),
  violates: violates(),
  unreviewed: unreviewed(),
  position: position(),
  active: active(), // false = esgotado ou retirado
}, (t) => [index().on(t.menuId)]);

/* ---------- Entregas ---------- */

export const zones = pgTable("zones", {
  id: id(),
  legacyCode: legacyCode().unique(), // 'E1'
  name: text().notNull(),
  feeCents: integer().notNull(),
  position: position(),
  active: active(),
  archivedAt: archivedAt(),
}, (t) => [check("zones_fee", sql`${t.feeCents} >= 0`)]);

/* Regras gerais de entrega: uma única linha (id = 1). */
export const deliveryRules = pgTable("delivery_rules", {
  id: integer().primaryKey().default(1),
  weekdays: smallint().array().notNull(), // 1 = segunda … 7 = domingo
  dailyCapacity: integer().notNull(), // encomendas por dia
  minDays: smallint().notNull(), // antecedência mínima em dias
  cutoffTime: time().notNull(), // passada esta hora (Lisboa), conta mais um dia
  horizonDays: smallint().notNull(), // até quantos dias à frente se pode escolher
}, (t) => [
  check("delivery_rules_single", sql`${t.id} = 1`),
  check("delivery_rules_valid", sql`${t.dailyCapacity} >= 0 and ${t.minDays} >= 0 and ${t.horizonDays} >= 0`),
]);

/* Exceções por data. closed = false abre o dia, mesmo que o dia da semana não esteja disponível. */
export const deliveryExceptions = pgTable("delivery_exceptions", {
  date: date().primaryKey(),
  closed: boolean().notNull(),
  capacity: integer(), // null = capacidade por omissão
  note: text(), // 'Feriado', interna
}, (t) => [check("delivery_exceptions_capacity", sql`${t.capacity} >= 0`)]);

/* ---------- Clientes e pedidos ---------- */

export const customers = pgTable("customers", {
  id: id(),
  phone: text().notNull().unique(), // E.164, ver src/lib/phone.ts
  name: text(),
  notes: text(), // internas da equipa, nunca mostrar na loja
  companyName: text(), // opcional; só a equipa e o próprio cliente o veem
  discountPercent: smallint().notNull().default(0), // na loja só conta com o cliente identificado
  /* Registo junto a outro: fica só para reconhecer o telemóvel antigo. Aponta sempre para o registo final, nunca há cadeias. */
  mergedIntoId: integer().references((): AnyPgColumn => customers.id),
  lastLoginAt: at(), // última entrada na loja com código; null = nunca entrou
  publicId: uuid().notNull().defaultRandom(), // o que o browser do cliente recebe em vez do id, que diria quantos clientes há
  accessCodeHash: text().unique(), // sha256 do código de cliente, que é também o do link de entrada; null = não tem
  accessCodeAt: at(), // quando a equipa o criou
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index().on(t.mergedIntoId), check("customers_phone_e164", sql`${t.phone} ~ '^\\+[1-9][0-9]{7,14}$'`), check("customers_discount", sql`${t.discountPercent} between 0 and 100`)]);

/* Moradas do cliente. Só se gravam em src/db/addresses.ts, que garante haver sempre uma padrão e o limite por cliente. Os pedidos
   guardam o seu próprio texto. `address` vazia: só se sabe a zona, e a loja não a mostra. */
export const customerAddresses = pgTable("customer_addresses", {
  id: uuid().primaryKey().defaultRandom(), // vai para o browser do cliente: aleatório, para não dizer quantas há
  customerId: integer().notNull().references(() => customers.id, { onDelete: "cascade" }),
  address: text().notNull(),
  zoneId: integer().references(() => zones.id), // null = por indicar
  isDefault: boolean().notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index().on(t.customerId),
  uniqueIndex("customer_addresses_one_default").on(t.customerId).where(sql`${t.isDefault}`),
  check("customer_addresses_filled", sql`${t.address} <> '' or ${t.zoneId} is not null`),
]);

/* Códigos de cliente errados, por IP. Uma linha apaga-se com um código certo ou 24 horas depois de `blockedUntil`. */
export const codeFailures = pgTable("code_failures", {
  ip: text().primaryKey(), // ver ipGroup(), em src/lib/lockout.ts
  failures: integer().notNull(),
  blockedUntil: at().notNull(), // nos primeiros erros, que não bloqueiam, é a hora do erro
});

/* Aparelhos onde o cliente entrou na loja com um código. Terminar uma sessão é apagar a linha. */
export const customerSessions = pgTable("customer_sessions", {
  tokenHash: text().primaryKey(), // sha256 do token que está no cookie
  customerId: integer().notNull().references(() => customers.id, { onDelete: "cascade" }),
  phone: text().notNull(), // o número que foi confirmado, que pode ser o antigo de um registo junto; com código de cliente, o da ficha
  expiresAt: at().notNull(),
  createdAt: createdAt(),
}, (t) => [index().on(t.customerId)]);

/* Códigos pedidos na loja. Servem também para os limites e o resumo em Loja, e apagam-se ao fim de 24 horas.
   Sem o `challenge`, que só o browser que pediu tem, a tabela não chega para descobrir o código. */
export const loginCodes = pgTable("login_codes", {
  id: id(),
  phone: text().notNull(),
  ip: text().notNull(),
  challengeHash: text().notNull().unique(), // sha256(challenge)
  codeHash: text().notNull(), // sha256(challenge + código)
  attempts: smallint().notNull().default(0),
  usedAt: at(),
  error: text(), // código da falha no envio
  createdAt: createdAt(),
}, (t) => [index().on(t.createdAt)]);

export const paymentMethods = pgTable("payment_methods", {
  id: id(),
  name: text().notNull().unique(),
  position: position(),
  active: active(),
  archivedAt: archivedAt(),
});

export const orderStatus = pgEnum("order_status", ["criado", "recebido", "aprovado", "em_preparacao", "entregue", "arquivado"]);
export const paymentStatus = pgEnum("payment_status", ["por_combinar", "a_cobrar", "pago"]);

export type AppliedPack = { label: string; packs: number[]; quantity: number; savingCents: number };

export const orders = pgTable("orders", {
  id: id(), // interno: diria quantos pedidos há. Só aparece nos endereços do admin
  reference: text().notNull().unique().$defaultFn(randomReference), // o número que toda a gente vê: orderNumber('K7QF2M') → '#K7QF2M'. Não abre nada
  token: text().notNull().unique(), // a referência e 8 caracteres ao acaso, para o link público (nunca usar o id)
  idempotencyKey: uuid().unique(), // criada no browser: repetir o mesmo envio devolve o mesmo pedido
  status: orderStatus().notNull().default("criado"),
  customerId: integer().references(() => customers.id), // null = cliente apagado (RGPD), e o pedido fica sem dados pessoais
  customerName: text(), // como foi indicado neste pedido
  customerPhone: text(),
  phoneVerified: boolean(), // true: cliente identificado, por WhatsApp ou código de cliente; false: pedido da loja sem sessão; null: não se aplica
  zoneId: integer().notNull().references(() => zones.id),
  zoneName: text().notNull(),
  address: text().notNull(),
  notes: text(), // do cliente
  internalNotes: text(), // da equipa, nunca mostrar no link público
  deliveryDate: date().notNull(),
  routePosition: integer(), // ordem na rota do dia; null = por ordenar
  paymentMethodId: integer().references(() => paymentMethods.id),
  paymentStatus: paymentStatus().notNull().default("por_combinar"),
  paidAt: at(),
  subtotalCents: integer().notNull(), // a preços normais
  discountCents: integer().notNull(), // desconto total: cliente + pacotes + manual
  customerDiscountPercent: smallint().notNull().default(0), // a percentagem do cliente com que o pedido foi feito
  customerDiscountCents: integer().notNull().default(0), // a parte de discountCents que veio dela
  manualDiscountCents: integer().notNull().default(0), // parte de discountCents que a equipa deu à mão
  deliveryFeeCents: integer().notNull(),
  totalCents: integer().notNull(),
  useCredits: boolean().notNull().default(false), // o cliente pediu para pagar com créditos; só se descontam ao aprovar
  creditCents: integer().notNull().default(0), // descontado agora: −(soma dos movimentos do pedido). Só settleOrder() o calcula
  tradeCreditCents: integer().notNull().default(0), // parte de creditCents que veio de trocas; o resto foi pago antes
  receivedCents: integer().notNull().default(0), // dinheiro já registado como recebido
  packs: jsonb().$type<AppliedPack[]>().notNull().default([]), // pacotes aplicados, para mostrar
  reminderSentAt: at(), // último lembrete aberto no WhatsApp pela equipa
  reminderUserId: integer().references(() => users.id), // quem o abriu
  dispatchedAt: at(), // saiu para entrega; é do dia, como o lembrete, e não é um estado
  noticesConsent: boolean().notNull().default(false), // na loja, a frase dos avisos por WhatsApp foi mostrada e aceite
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index().on(t.deliveryDate, t.status),
  index().on(t.customerId),
  index().on(t.createdAt),
  check("orders_total", sql`${t.totalCents} = ${t.subtotalCents} - ${t.discountCents} + ${t.deliveryFeeCents}`),
  check("orders_amounts", sql`${t.subtotalCents} >= 0 and ${t.discountCents} between 0 and ${t.subtotalCents} and ${t.deliveryFeeCents} >= 0`),
  check("orders_manual_discount", sql`${t.manualDiscountCents} >= 0 and ${t.customerDiscountCents} >= 0 and ${t.manualDiscountCents} + ${t.customerDiscountCents} <= ${t.discountCents}`),
  check("orders_customer_discount", sql`${t.customerDiscountPercent} between 0 and 100`),
  check("orders_credits", sql`${t.creditCents} between 0 and ${t.totalCents} and ${t.tradeCreditCents} between 0 and ${t.creditCents}`),
  check("orders_received", sql`${t.receivedCents} >= 0`),
  check("orders_paid_covered", sql`${t.paymentStatus} <> 'pago' or ${t.creditCents} + ${t.receivedCents} >= ${t.totalCents}`),
  check("orders_paid_at", sql`(${t.paymentStatus} = 'pago') = (${t.paidAt} is not null)`),
]);

/* Avisos automáticos por WhatsApp, um por linha. Só nascem em queueNotice(), de src/db/notices.ts. Sem telemóvel, sem texto e
   sem o id da mensagem da Meta, que pode conter o número. */
export const noticeKind = pgEnum("notice_kind", ["confirmado", "a_caminho"]);
export const noticeStatus = pgEnum("notice_status", ["por_enviar", "enviado", "entregue", "falhou", "simulado"]);
export const orderNotices = pgTable("order_notices", {
  id: id(),
  orderId: integer().notNull().references(() => orders.id, { onDelete: "cascade" }),
  kind: noticeKind().notNull(),
  key: text().notNull().unique(), // ver noticeKey(), em src/lib/notices.ts: é o que garante um só aviso
  status: noticeStatus().notNull().default("por_enviar"),
  sendAfter: at().notNull(),
  attempts: integer().notNull().default(0),
  claimedAt: at(), // início da última tentativa
  sentAt: at(),
  deliveredAt: at(),
  error: text(), // código da Meta ou nosso, ver noticeError()
  createdAt: createdAt(),
}, (t) => [index().on(t.orderId), index().on(t.sendAfter).where(sql`${t.status} = 'por_enviar'`)]);

/* Quem respondeu a um aviso ou pediu para parar. Sem `stoppedAt`, apaga-se ao fim de 30 dias. Nunca guarda o que a pessoa escreveu. */
export const whatsappContacts = pgTable("whatsapp_contacts", {
  address: text().primaryKey(), // telemóvel E.164 ou, se a Meta não o enviar, o id de utilizador dela
  lastMessageAt: at(),
  repliedAt: at(), // última resposta automática
  stoppedAt: at(),
});

/* Créditos em euros. O saldo de um cliente é sempre a soma dos seus movimentos, no total e em cada origem, e nunca é
   negativo. Só se gravam em src/db/credits.ts. Sem `on delete`: não se apaga um pedido ou cliente com movimentos. */
export const creditKind = pgEnum("credit_kind", ["atribuicao", "retirada", "desconto", "devolucao"]);
/* troca: serviço prestado ou oferta, conta como desconto. pago_antes: o dinheiro já entrou, conta como receita na entrega. */
export const creditSource = pgEnum("credit_source", ["troca", "pago_antes"]);
export const creditMovements = pgTable("credit_movements", {
  id: id(),
  customerId: integer().references(() => customers.id), // null = cliente apagado (RGPD)
  kind: creditKind().notNull(),
  source: creditSource().notNull(),
  amountCents: integer().notNull(), // com sinal: retiradas e descontos são negativos
  orderId: integer().references(() => orders.id), // só nos descontos e devoluções
  paymentMethodId: integer().references(() => paymentMethods.id), // só nas atribuições pagas antes, como receivedOn
  receivedOn: date(), // dia em que o dinheiro entrou
  userId: integer().references(() => users.id),
  note: text(), // da equipa, nunca mostrar na loja
  key: uuid().unique(), // criada no browser, só nas atribuições e retiradas: repetir o envio não grava duas vezes
  createdAt: createdAt(),
}, (t) => [
  index().on(t.customerId),
  index().on(t.orderId),
  check("credit_movements_sign", sql`${t.amountCents} <> 0 and (${t.amountCents} > 0) = (${t.kind} in ('atribuicao', 'devolucao'))`),
  check("credit_movements_order", sql`(${t.orderId} is not null) = (${t.kind} in ('desconto', 'devolucao'))`),
  check("credit_movements_key", sql`(${t.key} is not null) = (${t.kind} in ('atribuicao', 'retirada'))`),
  check("credit_movements_paid", sql`(${t.paymentMethodId} is not null) = (${t.kind} = 'atribuicao' and ${t.source} = 'pago_antes') and (${t.receivedOn} is not null) = (${t.paymentMethodId} is not null)`),
]);

/* Tentativas de encomenda na loja, para o limite por IP. Apagam-se ao fim de 24 horas. */
export const orderAttempts = pgTable("order_attempts", {
  id: id(),
  ip: text().notNull(),
  createdAt: createdAt(),
}, (t) => [index().on(t.createdAt)]);

export const orderStatusHistory = pgTable("order_status_history", {
  id: id(),
  orderId: integer().notNull().references(() => orders.id, { onDelete: "cascade" }),
  fromStatus: orderStatus(), // null na criação
  toStatus: orderStatus().notNull(),
  userId: integer().references(() => users.id), // null = cliente, na loja
  createdAt: createdAt(),
}, (t) => [index().on(t.orderId)]);

/* Cópia do que foi pedido. Os textos e preços são os do momento; os ids servem só para estatísticas. */
export const orderItems = pgTable("order_items", {
  id: id(),
  orderId: integer().notNull().references(() => orders.id, { onDelete: "cascade" }),
  position: position(),
  kind: categoryKind().notNull(),
  categoryId: integer().notNull().references(() => categories.id),
  categoryName: text().notNull(),
  sizeId: integer().references(() => mealSizes.id),
  sizeName: text(), // código do tamanho, 'M'
  menuItemId: integer().references(() => weeklyMenuItems.id),
  productId: integer().references(() => products.id),
  name: text().notNull(),
  description: text(),
  unitPriceCents: integer().notNull(), // preço normal, inclui extraCents
  extraCents: integer().notNull().default(0),
  customerDiscountCents: integer().notNull().default(0), // desconto do cliente, por unidade
  quantity: integer().notNull(),
}, (t) => [
  index().on(t.orderId),
  index().on(t.menuItemId),
  index().on(t.productId),
  check("order_items_valid", sql`${t.quantity} > 0 and ${t.extraCents} >= 0 and ${t.unitPriceCents} >= ${t.extraCents}`),
  check("order_items_customer_discount", sql`${t.customerDiscountCents} between 0 and ${t.unitPriceCents}`),
]);

/* Ingredientes de uma marmita personalizada ou poke, um por linha (repetidos contam duas vezes). */
export const orderItemComponents = pgTable("order_item_components", {
  orderItemId: integer().notNull().references(() => orderItems.id, { onDelete: "cascade" }),
  position: smallint().notNull(),
  ingredientId: integer().references(() => ingredients.id),
  pokeOptionId: integer().references(() => pokeOptions.id),
  role: text().notNull(), // 'Base', 'Proteína', 'Ingrediente'… no momento
  name: text().notNull(),
  extraCents: integer().notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.orderItemId, t.position] }),
  index().on(t.ingredientId),
  index().on(t.pokeOptionId),
]);

/* ---------- Compras ---------- */

/* Lista de compras da equipa. A quantidade faz parte do texto. */
export const shoppingItems = pgTable("shopping_items", {
  id: id(),
  text: text().notNull(),
  deliveryDate: date(), // a entrega a que se destina; null = 'Sem dia'
  doneAt: at(), // riscado como comprado
  doneBy: integer().references(() => users.id), // quem riscou
  clearedAt: at(), // saiu da lista em "Limpar comprados"; a linha fica para sugerir o texto
  createdAt: createdAt(),
}, (t) => [check("shopping_items_cleared", sql`${t.clearedAt} is null or ${t.doneAt} is not null`)]);

/* ---------- Site ---------- */

/* Textos e regras soltas, por chave. Tipos e valores iniciais em src/db/settings.ts. */
export const settings = pgTable("settings", {
  key: text().primaryKey(),
  value: jsonb().$type<Record<string, unknown>>().notNull(),
  updatedAt: updatedAt(),
});

export const galleryItems = pgTable("gallery_items", {
  id: id(),
  url: text().notNull(), // '/images/galeria/04.jpg' ou URL completo
  posterUrl: text(), // capa, só nos vídeos
  alt: text().notNull(),
  linkUrl: text(), // null = perfil do Instagram
  position: position(),
  active: active(),
  archivedAt: archivedAt(),
});

/* O que a importação dos ficheiros antigos já trouxe. Cada chave entra uma única vez,
   por isso o que for editado ou apagado no admin nunca é reposto. */
export const legacyImports = pgTable("legacy_imports", {
  key: text().primaryKey(),
  createdAt: createdAt(),
});
