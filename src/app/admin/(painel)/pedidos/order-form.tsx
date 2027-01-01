"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Banner, Button, Card, Checkbox, EmptyState, Field, Input, Select, Text, Textarea, confirm, toast } from "uizg";
import type { DraftErrors, KnownCustomer, OrderDraft, OrderView, ViewLine } from "@/db/orders";
import { creditMessage, isConfirmed, settle } from "@/lib/credits";
import { euroInput, formatEuro, orderNumber } from "@/lib/format";
import { itemTitle, missedDiscount, type OrderAmounts } from "@/lib/orders";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { create, preview, save, type LegacyRead } from "./actions";
import { attempt } from "../attempt";
import { confirmCredits } from "./confirm-credits";
import { AmountRows, ErasedCustomer, LinePrice, LineText } from "./order-parts";
import { ItemDrawer, Quantity } from "./item-drawer";
import type { FormOptions } from "./options";
import { LegacyImport } from "./legacy-import";
import styles from "./pedidos.module.css";
import { useUnsavedGuard } from "./unsaved-guard";

type Fields = Omit<OrderDraft, "items" | "zoneId"> & { zoneId: string };
const noAmounts: OrderAmounts = { subtotalCents: 0, customerDiscountPercent: 0, customerDiscountCents: 0, packDiscountCents: 0, manualDiscountCents: 0, feeCents: 0, totalCents: 0, packs: [] };

const fieldsOf = (order: OrderView | null): Fields => ({
  legacyCode: "",
  deliveryDate: order?.deliveryDate ?? "", name: order?.name ?? "", phone: order ? formatPhone(order.phone) : "", zoneId: order ? String(order.zoneId) : "",
  address: order?.address ?? "", notes: order?.notes ?? "", internalNotes: order?.internalNotes ?? "",
  fee: order ? euroInput(order.amounts.feeCents) : "0,00", discount: order?.amounts.manualDiscountCents ? euroInput(order.amounts.manualDiscountCents) : "",
  applyDiscount: !order || order.amounts.customerDiscountPercent > 0,
  useCredits: false,
});
/* Só o que o servidor pode receber: ids, referências e quantidades, nunca preços. */
const draftOf = (fields: Fields, lines: ViewLine[]): OrderDraft =>
  ({ ...fields, zoneId: Number(fields.zoneId) || null, items: lines.map(({ id, ref, legacy, quantity }) => ({ id, ref, legacy, quantity })) });

type Props = { options: FormOptions } & (
  | { order: OrderView; fresh: OrderView; version: string; onSaved: (order: OrderView) => void; onClose: () => void; token?: undefined }
  | { order: null; token: string; fresh?: undefined; version?: undefined; onSaved?: undefined; onClose?: undefined }
);

/* O mesmo formulário edita um pedido (order) e cria um à mão (token). `onClose` volta à leitura, depois de gravar ou de cancelar. */
export function OrderForm({ options, order, fresh, version, onSaved, onClose, token }: Props) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [fields, setFields] = useState(() => fieldsOf(order));
  const [lines, setLines] = useState<ViewLine[]>(order?.lines ?? []);
  const [amounts, setAmounts] = useState(order?.amounts ?? noAmounts);
  const [percent, setPercent] = useState(order?.discountPercent ?? 0); // a que a caixa do desconto aplica
  const [errors, setErrors] = useState<DraftErrors>({});
  const [dayWarning, setDayWarning] = useState<string | null>(null);
  const [customer, setCustomer] = useState<KnownCustomer | null>(null);
  const [conflict, setConflict] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [saving, startSaving] = useTransition();
  const [created, setCreated] = useState(false);

  const draft = JSON.stringify(draftOf(fields, lines));
  const saved = JSON.stringify(draftOf(fieldsOf(order), order?.lines ?? []));
  const dirty = draft !== saved && !created;

  const load = useCallback(() => {
    setFields(fieldsOf(order));
    setLines(order?.lines ?? []);
    setAmounts(order?.amounts ?? noAmounts);
    setPercent(order?.discountPercent ?? 0);
    setErrors({});
    setDayWarning(null);
    setCustomer(null);
    setConflict(false);
  }, [order]);
  useUnsavedGuard(dirty, load);

  /* A página trouxe uma versão mais nova (outra pessoa, ou voltar a uma página guardada). Com alterações
     por gravar não se toca em nada: ao gravar, o servidor avisa do conflito. */
  useEffect(() => {
    if (fresh && !dirty && fresh.version > version) onSaved(fresh); // datas ISO: depois de gravar, a página ainda traz a antiga por instantes
  }, [fresh, dirty, version, onSaved]);

  /* Pré-visualização do servidor, um instante depois da última alteração. Só conta a resposta ao que está no ecrã. */
  const latest = useRef(draft);
  const [checked, setChecked] = useState(saved);
  useEffect(() => {
    latest.current = draft;
    if (draft === checked) return;
    const timer = setTimeout(async () => {
      const result = await preview(order?.id ?? null, JSON.parse(draft)).catch(() => null); // sem rede, tenta na próxima alteração
      if (!result || latest.current !== draft) return;
      setChecked(draft);
      setAmounts(result.amounts);
      setPercent(result.discountPercent);
      setDayWarning(result.dayWarning);
      setCustomer(result.customer);
      if (!result.errors.items) setLines(result.lines); // já com os iguais somados
      const { fee, discount, items } = result.errors;
      // Os campos por preencher só se assinalam ao gravar; aqui apagam-se os que já ficaram bem.
      setErrors((before) => ({
        ...Object.fromEntries(Object.entries(before).filter(([field]) => field in result.errors)),
        ...(fee && { fee }), ...(discount && { discount }), ...(items && latest.current.includes('"quantity"') && { items }),
      }));
    }, 300);
    return () => clearTimeout(timer);
  }, [draft, checked, order?.id]);

  const set = (patch: Partial<Fields>) => setFields((f) => ({ ...f, ...patch }));
  const pickAddress = ({ address, zoneId }: KnownCustomer["addresses"][number]) => {
    const zone = options.zones.find((z) => z.id === zoneId);
    set({ ...(address && { address }), ...(zone && { zoneId: String(zone.id), fee: euroInput(zone.feeCents) }) });
  };
  const setZone = (zoneId: string) => {
    const zone = options.zones.find((z) => String(z.id) === zoneId);
    set({ zoneId, ...(zone && { fee: euroInput(zone.feeCents) }) });
  };
  const text = (name: Exclude<keyof Fields, "useCredits" | "applyDiscount">) => ({ value: fields[name], onChange: (e: { target: { value: string } }) => set({ [name]: e.target.value }) });

  /* Importar outra vez substitui o que veio do código anterior e mantém o que se acrescentou à mão. */
  const importLegacy = (read: LegacyRead) => {
    setLines([...lines.filter((l) => l.legacy === undefined), ...read.lines]);
    set({ legacyCode: read.code, ...(read.zoneId && { zoneId: String(read.zoneId), fee: euroInput(read.feeCents!) }) });
  };

  const showErrors = (found: DraftErrors) => {
    setErrors(found);
    // Depois de o React assinalar os campos, o foco vai para o primeiro.
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[aria-invalid=true], [data-invalid=true]")?.focus());
  };
  const submit = () => startSaving(async () => {
    if (saving) return;
    const input = draftOf(fields, lines);
    if (!order) {
      /* Os créditos descontam-se logo ao criar: pergunta-se com o total e o saldo de agora, e não com os da pré-visualização. */
      if (input.useCredits) {
        const now = await attempt(() => preview(null, input));
        if (!now) return;
        if (Object.keys(now.errors).length) return showErrors(now.errors);
        if (!await confirmCredits({
          id: 0, reference: token.split("-")[0], status: "criado", phone: normalizePhone(input.phone), phoneVerified: null, useCredits: true,
          totalCents: now.amounts.totalCents, creditCents: 0, receivedCents: 0, balanceCents: now.customer?.balanceCents ?? 0,
        })) return;
      }
      const result = await attempt(() => create(token, input));
      if (!result) return;
      if ("errors" in result) return showErrors(result.errors);
      setCreated(true);
      toast({ title: `Pedido ${orderNumber(result.reference)} criado e confirmado`, description: result.credits && creditMessage(result.credits), color: "success" });
      router.replace(`/admin/pedidos/${result.id}`);
      return;
    }
    const result = await attempt(() => save(order.id, version, input));
    if (!result) return;
    if (result.ok) {
      onSaved(result.order);
      onClose();
      toast({ title: `${orderNumber(order.reference)} gravado`, description: [
        result.credits && creditMessage(result.credits),
        result.order.deliveryDate !== order.deliveryDate && (result.order.status === "confirmado" || result.order.status === "em_preparacao") && "O dia mudou. Envia ao cliente a mensagem com o dia novo.",
      ].filter(Boolean).join(" ") || undefined, color: "success" });
    } else if (result.reason === "invalid") showErrors(result.errors);
    else setConflict(true);
  });
  const cancel = async () => {
    if (saving) return;
    if (dirty && !await confirm({ title: "Descartar as alterações?", description: "O que mudaste neste pedido não fica gravado.", confirmLabel: "Descartar", cancelLabel: "Continuar a editar", danger: true })) return;
    onClose?.();
  };

  /* Gravar um pedido só mantém ou devolve créditos. Num pedido novo mostra-se o que se vai descontar ao criá-lo. */
  const { totalCents } = amounts;
  const balanceCents = order ? 0 : customer?.balanceCents ?? 0;
  const { creditCents, receivedCents } = fresh ?? { creditCents: 0, receivedCents: 0 };
  const money = settle({ totalCents, creditCents, receivedCents }, {
    active: fresh ? fresh.erased || (fresh.useCredits && isConfirmed(fresh.status)) : fields.useCredits, draw: !fresh, balanceCents,
  });
  /* Só enquanto o número for o do pedido: outro foi a equipa que o escreveu. */
  const missed = fresh && !fields.applyDiscount && fields.phone === formatPhone(fresh.phone) ? missedDiscount(fresh) : 0;
  const extraCents = receivedCents + money.creditCents - totalCents;
  const totalChanged = order && totalCents !== order.amounts.totalCents;
  const current = options.zones.find((z) => String(z.id) === fields.zoneId);
  return (
    <form ref={form} className={styles.form} noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {missed > 0 && (
        <Banner color="warning" title={`Este número tem ${missed}% de desconto`} description="O pedido foi feito sem confirmar o número. Confirma no WhatsApp que é mesmo o cliente antes de aplicar."
          actionsPosition="bottom" actions={<Button onClick={() => { set({ applyDiscount: true }); requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[data-discount] input")?.focus()); }}>Aplicar desconto</Button>} />
      )}
      <div className={order ? styles.form : styles.columns}>
      <div className={styles.form}>
      {!order && <LegacyImport onImport={importLegacy} totalCents={amounts.totalCents} />}
      <Card title="Cliente e entrega">
        <div className={styles.stack}>
          {order?.erased ? <ErasedCustomer /> : (
            <div className={styles.pair}>
              <Field label="Telemóvel" hint={errors.phone} error={!!errors.phone}><Input type="tel" autoComplete="off" {...text("phone")} onChange={(e) => set({ phone: e.target.value, useCredits: false, ...(!order && { applyDiscount: true }) })} /></Field>
              <Field label="Nome" hint={errors.name} error={!!errors.name}><Input autoComplete="off" maxLength={120} {...text("name")} /></Field>
            </div>
          )}
          {customer && (
            <Banner
              color="primary"
              title={`Este número já é de ${customer.name ?? "um cliente sem nome"}`}
              description={`O pedido fica ligado a essa ficha e o nome guardado não muda.`}
              actionsPosition="bottom"
              actions={!order && (
                <Button onClick={() => {
                  if (customer.name) set({ name: customer.name });
                  if (customer.addresses.length) pickAddress(customer.addresses[0]);
                }}>Usar dados anteriores</Button>
              )}
            />
          )}
          {balanceCents > 0 && (
            <Checkbox checked={fields.useCredits} onChange={(e) => set({ useCredits: e.target.checked })} label="Usar créditos do cliente" description={`Saldo: ${formatEuro(balanceCents)}. Descontam-se ao criar o pedido.`} />
          )}
          <Field label="Dia de entrega" hint={errors.deliveryDate} error={!!errors.deliveryDate}><Input type="date" {...text("deliveryDate")} /></Field>
          {dayWarning && <Banner color="warning" title={dayWarning} description="Podes gravar na mesma." />}
          <div className={styles.pair}>
            <Field label="Zona" hint={errors.zoneId} error={!!errors.zoneId}>
              <Select value={fields.zoneId} placeholder="Escolher zona" onChange={(e) => setZone(e.target.value)} options={options.zones.map((z) => ({ value: String(z.id), label: z.name }))} />
            </Field>
            <Field label="Taxa de entrega (€)" hint={errors.fee ?? (current && `Taxa da zona: ${formatEuro(current.feeCents)}`)} error={!!errors.fee}>
              <Input inputMode="decimal" autoComplete="off" {...text("fee")} />
            </Field>
          </div>
          {!order?.erased && (
            <>
              {!!customer?.addresses.length && (
                <Field label="Moradas do cliente" hint="Escolher uma preenche a morada, a zona e a taxa.">
                  <Select value={customer.addresses.find((a) => a.address === fields.address && String(a.zoneId ?? "") === fields.zoneId)?.id ?? ""} placeholder="Escolher morada"
                    onChange={(e) => { const chosen = customer.addresses.find((a) => a.id === e.target.value); if (chosen) pickAddress(chosen); }}
                    options={customer.addresses.map((a) => ({ value: a.id, label: `${[a.address, options.zones.find((z) => z.id === a.zoneId)?.name].filter(Boolean).join(" · ")}${a.isDefault ? " (padrão)" : ""}` }))} />
                </Field>
              )}
              <Field label="Morada" hint={fields.address.trim() ? undefined : "Sem morada. Podes gravar e completar depois."}>
                <Input autoComplete="off" maxLength={500} {...text("address")} />
              </Field>
              <Field label="Notas do cliente"><Textarea maxLength={2000} {...text("notes")} /></Field>
              <Field label="Notas internas" hint="Só a equipa vê."><Textarea maxLength={2000} {...text("internalNotes")} /></Field>
            </>
          )}
        </div>
      </Card>

      <Card title="Itens" trailing={<Button ref={addButton} icon="plus" data-invalid={!!errors.items} aria-describedby={errors.items ? "erro-itens" : undefined} onClick={() => setDrawer(true)}>Adicionar item</Button>}>
        {errors.items && <p id="erro-itens" className={styles.error}>{errors.items}</p>}
        {!lines.length && <EmptyState size="sm" icon="utensils" title="Ainda sem itens" description="Junta o que o cliente encomendou para ver o total."
          actions={<Button icon="plus" onClick={() => { addButton.current?.focus(); setDrawer(true); }}>Adicionar item</Button>} />}
        <ul className={styles.lines}>
          {lines.map((line, i) => {
            const title = `${itemTitle(line)}${line.sizeName ? ` ${line.sizeName}` : ""}`;
            const change = (quantity: number) => setLines(lines.map((l, j) => (j === i ? { ...l, quantity } : l)));
            return (
              <li key={line.id ?? `novo-${i}`} className={styles.line}>
                <LineText line={line} />
                <LinePrice line={line} />
                <div className={styles.lineControls}>
                  <Quantity value={line.quantity} onChange={change} item={title} />
                  <Button variant="ghost" icon="trash" aria-label={`Remover ${title}`} onClick={() => setLines(lines.filter((_, j) => j !== i))} />
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      </div>

      <div className={`${styles.form} ${order ? "" : styles.checkout}`}>
      <Card title="Total">
        <div className={styles.stack}>
          {percent > 0 && (
            <div data-discount=""><Checkbox checked={!!fields.applyDiscount} onChange={(e) => set({ applyDiscount: e.target.checked })} label={`Aplicar o desconto do cliente (${percent}%)`} /></div>
          )}
          <Field label="Desconto manual (€)" hint={errors.discount} error={!!errors.discount}>
            <Input inputMode="decimal" autoComplete="off" placeholder="0,00" {...text("discount")} />
          </Field>
          <dl className={styles.totals} aria-busy={draft !== checked}>
            <AmountRows amounts={amounts} creditCents={money.creditCents} receivedCents={receivedCents} dueCents={money.dueCents} />
          </dl>
          <span className="visually-hidden" role="status">Total {formatEuro(amounts.totalCents)}</span>
          {totalChanged && money.creditCents < creditCents && <Banner title={`Ao gravar, ${formatEuro(creditCents - money.creditCents)} de créditos voltam ao saldo do cliente`} />}
          {totalChanged && fresh?.paymentStatus === "pago" && money.dueCents > 0 && (
            <Banner color="warning" title={`Ao gravar, o pedido deixa de estar pago: faltam ${formatEuro(money.dueCents)}`} description={`Passa a “${fresh.paymentMethodId || receivedCents ? "A cobrar" : "Por combinar"}”.`} />
          )}
          {receivedCents > 0 && extraCents > 0 && <Banner color="warning" title={`Recebido a mais: ${formatEuro(extraCents)}`} description="O pedido continua pago. Acerta a diferença com o cliente." />}
        </div>
      </Card>

      {conflict && (
        <Banner
          color="danger" title="Este pedido mudou entretanto" description="Outra pessoa alterou-o, por isso não foi gravado. O que escreveste continua no ecrã; ao recarregar perde-se."
          actionsPosition="bottom" actions={<Button icon="refresh" onClick={() => location.reload()}>Recarregar</Button>}
        />
      )}
      <div className={styles.formFooter}>
        <Button type="submit" variant="fill" color="primary" size="lg" aria-disabled={saving}>{saving ? "A gravar…" : order ? "Gravar alterações" : "Criar pedido"}</Button>
        {order && <Button size="lg" aria-disabled={saving} onClick={cancel}>Cancelar</Button>}
        {order && dirty && <Text size="sm" tone="muted">Alterações por gravar</Text>}
      </div>
      </div>
      </div>
      <ItemDrawer open={drawer} onClose={() => setDrawer(false)} options={options} onAdd={(line) => setLines((all) => [...all, { ...line, id: null, customerDiscountCents: 0 }])} />
    </form>
  );
}
