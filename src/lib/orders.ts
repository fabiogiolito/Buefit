/* Regras dos pedidos no admin: estados, linhas e valores.
   Puro e sem base de dados; quem lê e grava é src/db/orders.ts. */
import type { AppliedPack } from "../db/schema.ts";
import type { CartRef, ResolvedItem } from "./cart.ts";
import type { DeliveryDay } from "./delivery.ts";
import { customerGroups, orderTotals, type CategoryKind, type PriceGroup } from "./pricing.ts";

/* ---------- Estados ---------- */

export const orderStatuses = ["criado", "recebido", "aprovado", "em_preparacao", "entregue", "arquivado"] as const;
export type OrderStatus = (typeof orderStatuses)[number];
export const paymentStatuses = ["por_combinar", "a_cobrar", "pago"] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

export const statusLabels: Record<OrderStatus, string> = {
  criado: "Criado", recebido: "Recebido", aprovado: "Aprovado", em_preparacao: "Em preparação", entregue: "Entregue", arquivado: "Arquivado",
};
export const paymentLabels: Record<PaymentStatus, string> = { por_combinar: "Por combinar", a_cobrar: "A cobrar na entrega", pago: "Pago" };

/* O passo seguinte de cada estado, que é o botão principal do pedido. */
export const nextStep: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  criado: { to: "recebido", label: "Marcar recebido" },
  recebido: { to: "aprovado", label: "Aprovar" },
  aprovado: { to: "em_preparacao", label: "Iniciar preparação" },
  em_preparacao: { to: "entregue", label: "Marcar entregue" },
};

/* ---------- Etapas ---------- */

export type StepStatus = Exclude<OrderStatus, "arquivado">;
const stepStatuses = orderStatuses.filter((s): s is StepStatus => s !== "arquivado");
export type HistoryEntry = { from: OrderStatus | null; to: OrderStatus; at: Date; by: string | null };
/* `at` a null numa etapa concluída: passou por lá, mas o histórico não diz quando. */
export type OrderStep = { status: StepStatus; state: "concluida" | "atual" | "saltada" | "por_fazer"; at: Date | null; by: string | null };

/* O caminho do pedido, do estado e do histórico (do mais recente para o mais antigo, como em getOrder()).
   Conta a última vez que se avançou para cada etapa: voltar atrás apaga as seguintes e não muda a data daquela a que se volta, e repor um
   arquivado também não. Só é saltada a etapa por cima da qual o histórico mostra que se passou. Num pedido arquivado nenhuma é a atual:
   a última concluída é até onde chegou, que é também para onde "Repor" o devolve. */
export function orderSteps(status: OrderStatus, history: HistoryEntry[]): OrderStep[] {
  const passed = new Map<number, HistoryEntry | "saltada">();
  for (const entry of history.toReversed()) {
    if (entry.to === "arquivado") continue;
    const to = stepStatuses.indexOf(entry.to);
    // Um pedido registado à mão já nasce recebido: foi criado nesse momento, pela mesma pessoa.
    if (entry.from === null) passed.set(0, entry);
    const from = entry.from === "arquivado" ? to : entry.from === null ? 0 : stepStatuses.indexOf(entry.from);
    for (const step of passed.keys()) if (step > to) passed.delete(step);
    for (let step = from + 1; step < to; step++) passed.set(step, "saltada");
    if (to > from || (passed.get(to) ?? "saltada") === "saltada") passed.set(to, entry);
  }
  const archived = status === "arquivado";
  const last = archived ? history.find((h) => h.to === "arquivado")?.from ?? "recebido" : status;
  const reached = stepStatuses.findIndex((s) => s === last);
  return stepStatuses.map((step, i) => {
    const entry = i <= reached ? passed.get(i) : undefined;
    if (entry === "saltada" && i < reached) return { status: step, state: "saltada", at: null, by: null };
    const done = entry && entry !== "saltada" ? { at: entry.at, by: entry.by } : { at: null, by: null };
    return { status: step, state: i > reached ? "por_fazer" : i === reached && !archived ? "atual" : "concluida", ...done };
  });
}

/* ---------- Itens ---------- */

/* Um prato na gaveta de itens. Os itens novos resolvem-se com resolveItem(), de cart.ts, como na loja. */
export type MenuItem = { id: number; categoryId: number; name: string; extraCents: number };

const componentKey = (c: { ingredientId: number | null; pokeOptionId: number | null; name: string }) =>
  c.ingredientId ? `i${c.ingredientId}` : c.pokeOptionId ? `p${c.pokeOptionId}` : c.name;

/* Igual para combinações com os mesmos componentes, por qualquer ordem. */
export const combinationKey = (components: Parameters<typeof componentKey>[0][]) => components.map(componentKey).sort().join("|");

/* Dois itens com a mesma chave são o mesmo produto ao mesmo preço, e juntam-se numa linha. */
const itemKey = (i: ResolvedItem) =>
  [i.kind, i.categoryId, i.sizeId, i.menuItemId, i.productId, i.name, i.unitPriceCents, i.customerDiscountCents, combinationKey(i.components)].join("/");

/* `ref` e `legacy` dizem de onde vem um item novo: do catálogo, ou da posição no código de um pedido antigo. */
export type OrderLine = ResolvedItem & { id: number | null; ref?: CartRef; legacy?: number; quantity: number };

export const MAX_QUANTITY = 999;

/* Os itens novos iguais a outro já no pedido, com o mesmo preço, somam à quantidade. */
export function mergeLines(lines: OrderLine[]): OrderLine[] {
  const merged: OrderLine[] = [];
  for (const line of lines) {
    const same = line.id === null && merged.find((m) => itemKey(m) === itemKey(line));
    if (same) same.quantity += line.quantity;
    else merged.push({ ...line });
  }
  return merged;
}

/* 'Frango com arroz', ou a combinação nas personalizadas, que se chamam todas da mesma maneira. */
export const itemTitle = (i: { kind: CategoryKind; name: string; description: string | null }) => (i.kind === "propria" && i.description) || i.name;

/* ---------- Valores ---------- */

export type OrderAmounts = {
  subtotalCents: number; customerDiscountPercent: number; customerDiscountCents: number; packDiscountCents: number; manualDiscountCents: number; feeCents: number; totalCents: number; packs: AppliedPack[];
};

/* A única conta do admin: serve a pré-visualização, a edição e a criação.
   `saved` é o pedido como está gravado: com os mesmos itens e quantidades, o desconto de pacotes não se
   recalcula, para corrigir uma morada nunca mudar o valor de um pedido antigo.
   O desconto do cliente já vem em cada linha; `discountPercent` serve para os pacotes. Se mudou, quem chama não passa `saved`.
   O desconto manual vem tal como foi escrito; quem grava recusa-o se passar de maxManualCents. */
export function orderAmounts(input: {
  lines: { id: number | null; categoryId: number; sizeId: number | null; quantity: number; unitPriceCents: number; customerDiscountCents?: number }[];
  groups: PriceGroup[]; // a preços normais
  discountPercent?: number;
  feeCents: number;
  manualDiscountCents: number;
  saved?: { lines: { id: number | null; quantity: number }[]; packDiscountCents: number; packs: AppliedPack[] } | null;
}): OrderAmounts & { maxManualCents: number } {
  const { lines, groups, feeCents, manualDiscountCents, saved, discountPercent = 0 } = input;
  const totals = orderTotals(lines, customerGroups(groups, discountPercent));
  const { subtotalCents, customerDiscountCents } = totals;
  const mineCents = subtotalCents - customerDiscountCents;
  const untouched = saved && lines.length === saved.lines.length
    && lines.every((line) => line.id !== null && saved.lines.some((s) => s.id === line.id && s.quantity === line.quantity));
  // Itens com preço antigo e tabelas novas: o desconto nunca pode passar do que o cliente paga pelos itens.
  const packDiscountCents = untouched ? saved.packDiscountCents : Math.min(totals.packDiscountCents, mineCents);
  const packs = untouched ? saved.packs : totals.packs.map(({ label, packs, quantity, savingCents }) => ({ label, packs, quantity, savingCents }));
  const maxManualCents = mineCents - packDiscountCents;
  const applied = Math.min(Math.max(0, manualDiscountCents), maxManualCents);
  return {
    subtotalCents, customerDiscountPercent: discountPercent, customerDiscountCents, packDiscountCents, packs, feeCents, maxManualCents, manualDiscountCents: applied,
    totalCents: maxManualCents - applied + feeCents,
  };
}

/* Um pedido por aprovar, feito sem identificação e sem desconto, de um número que hoje o tem: a percentagem, para avisar a equipa. 0 = nada a dizer. */
export const missedDiscount = (o: { status: OrderStatus; phoneVerified: boolean | null; discountPercent: number; amounts: Pick<OrderAmounts, "customerDiscountPercent"> }) =>
  o.phoneVerified === false && (o.status === "criado" || o.status === "recebido") && !o.amounts.customerDiscountPercent ? o.discountPercent : 0;

/* ---------- Entrega ---------- */

/* Aviso ao escolher o dia; a equipa pode gravar na mesma. `savedDate` é o dia que o pedido já ocupa
   (null se for novo ou arquivado): o próprio pedido não conta, nem se avisa da antecedência. */
export function dayWarning(date: string, days: DeliveryDay[], savedDate: string | null): string | null {
  if (!days.length) return null;
  const own = date === savedDate;
  if (date < days[0].date) return own ? null : "Este dia já passou.";
  const day = days.find((d) => d.date === date);
  if (!day) return own ? null : "Este dia ainda não está aberto na loja.";
  const booked = day.booked - (own ? 1 : 0);
  if (day.capacity === 0) return "Não há entregas neste dia.";
  if (booked >= day.capacity) return `Dia cheio: já tem ${booked} de ${day.capacity} ${day.capacity === 1 ? "pedido" : "pedidos"}.`;
  return day.reason === "antecedencia" && !own ? "Este dia já não cumpre a antecedência da loja." : null;
}

/* As escolhas ao aprovar: o dia do pedido, primeiro, e as próximas entregas com capacidade. O próprio pedido não ocupa lugar.
   `capacity` a null é um dia fora do que a loja mostra: já passou ou ainda não abriu. */
export type ApprovalDay = { date: string; own: boolean; capacity: number | null; booked: number };
const APPROVAL_DAYS = 4;
export function approvalDay(date: string, days: DeliveryDay[], deliveryDate: string): ApprovalDay {
  const day = days.find((d) => d.date === date);
  const own = date === deliveryDate;
  return { date, own, capacity: day?.capacity ?? null, booked: day ? day.booked - (own ? 1 : 0) : 0 };
}
export const approvalDays = (days: DeliveryDay[], deliveryDate: string): ApprovalDay[] =>
  [deliveryDate, ...days.filter((d) => d.capacity > 0 && d.date !== deliveryDate).slice(0, APPROVAL_DAYS).map((d) => d.date)].map((date) => approvalDay(date, days, deliveryDate));

/* '8 lugares livres' · '1 lugar livre' · 'Cheio, 20 de 20' */
export function placesText({ capacity, booked }: ApprovalDay): string | null {
  if (capacity === null) return null;
  if (!capacity) return "Sem entregas";
  const free = capacity - booked;
  return free > 0 ? `${free} ${free === 1 ? "lugar livre" : "lugares livres"}` : `Cheio, ${booked} de ${capacity}`;
}

/* dayWarning() não avisa quando o dia do próprio pedido já passou, porque o formulário o deixa ficar. Ao aprovar, avisa. */
export const approvalWarning = (date: string, days: DeliveryDay[], deliveryDate: string) =>
  dayWarning(date, days, deliveryDate) ?? (days.length && date < days[0].date ? "Este dia já passou." : null);

/* 'há 3 horas', 'há 12 dias' */
export function timeAgo(from: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - from.getTime()) / 6e4));
  const format = new Intl.RelativeTimeFormat("pt-PT", { numeric: "always" });
  if (minutes < 1) return "agora mesmo";
  if (minutes < 60) return format.format(-minutes, "minute");
  if (minutes < 60 * 24) return format.format(-Math.floor(minutes / 60), "hour");
  return format.format(-Math.floor(minutes / 60 / 24), "day");
}
