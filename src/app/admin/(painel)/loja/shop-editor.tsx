"use client";

import { Fragment, useRef, useState, type RefObject } from "react";
import { Badge, Banner, Button, confirm, EmptyState, Field, Input, NumberInput, Radio, Segmented, Select, Switch, Text, Textarea, toast } from "uizg";
import { isPending, type DietInfo } from "@/lib/catalog";
import { fillTemplate, formatEuro, whatsappUrl } from "@/lib/format";
import { messageVariables, requiredVariables, templateError } from "@/lib/messages";
import { exampleOrder, noticeParams, noticeTemplates, renderNotice, type NoticeKind } from "@/lib/notices";
import { normalizePhone } from "@/lib/phone";
import { pokePrice } from "@/lib/pricing";
import type { ItemState } from "../components/actions";
import css from "../components/admin.module.css";
import { ItemListWithArchive } from "../components/item-list";
import { PriceInput } from "../components/price-input";
import { EditDrawer, run, SaveBar, toastError, useDraft, useErrorFocus } from "../components/save";
import { classifyDiet, saveDiet, savePaymentMethod, saveShopSettings, saveZone, type ClassifiedList, type DietAnswer, type ShopForm } from "./actions";

export type Classifiable = { list: ClassifiedList; id: number; name: string; where: string; diets: DietInfo };
type Zone = { id: number; name: string; feeCents: number; state: ItemState };
type Payment = { id: number; name: string; state: ItemState };
type Diet = { key: string; name: string; type: "alergeneo" | "dieta"; state: ItemState };
type Settings = Required<ShopForm>;
type Codes = { asked: number; failed: number; lastError: string | null }; // últimas 24 horas
type Delivery = { weekdays: string; capacity: number; cutoff: string; next: string[] }; // textos já prontos
type Editing = { kind: "zona" | "pagamento" | "dieta" | "rever"; id: string | null };

const external = { target: "_blank", rel: "noopener" };
const typeNames = { alergeneo: "Alergéneos", dieta: "Dietas especiais" };
const messageNames: Record<string, { label: string; hint: string }> = {
  order: { label: "Mensagem do pedido", hint: "O cliente envia-a ao terminar a encomenda." },
  confirmed: { label: "Mensagem de confirmação", hint: "Aparece pronta a enviar ao confirmar um pedido que ainda falta pagar." },
  confirmedPaid: { label: "Mensagem de confirmação, sem nada a pagar", hint: "Igual, para um pedido já pago ou coberto por créditos." },
  reminder: { label: "Mensagem de lembrete", hint: "A equipa envia-a antes da entrega." },
  login: { label: "Mensagem do link de entrada", hint: "A equipa envia-a ao cliente, a partir da ficha dele." },
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const noticeHints: Record<NoticeKind, string> = { confirmado: "Sai 30 segundos depois de confirmares um pedido da loja.", a_caminho: "Sai 30 segundos depois de tocares em “A caminho”, na agenda do dia." };

const codesText = ({ asked, failed, lastError }: Codes) => !asked ? "Nenhum código pedido nas últimas 24 horas."
  : `Últimas 24 horas: ${asked} ${asked === 1 ? "código pedido" : "códigos pedidos"}, ${failed} ${failed === 1 ? "falhou" : "falharam"}.${lastError ? ` Último erro: ${lastError}.` : ""}`;

export function ShopEditor({ delivery, zones, payments, diets, items, settings, codes, live, versions }: { delivery: Delivery | null; zones: Zone[]; payments: Payment[]; diets: Diet[]; items: Classifiable[]; settings: Settings; codes: Codes | null; live: boolean; versions: Record<string, string> }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const { draft, base, version, dirty, setDraft, discard, saved } = useDraft(settings, JSON.stringify(versions));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const root = useErrorFocus<HTMLFieldSetElement>(errors);
  const pendingFor = (key: string) => items.filter((i) => isPending(i.diets, key));
  const close = () => setEditing(null);
  /* O botão do estado vazio desaparece ao criar o primeiro: o foco volta ao do cabeçalho. */
  const [newZone, newDiet, newPayment] = [useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null)];
  const createFirst = (kind: Editing["kind"], header: RefObject<HTMLButtonElement | null>) => { header.current?.focus(); setEditing({ kind, id: null }); };

  const save = async () => {
    setSaving(true);
    const result = await run(() => saveShopSettings({
      ...(!same(draft.poke, base.poke) && { poke: draft.poke }),
      ...(draft.whatsapp !== base.whatsapp && { whatsapp: draft.whatsapp }),
      ...(!same(draft.messages, base.messages) && { messages: draft.messages }),
      ...(!same(draft.notices, base.notices) && { notices: draft.notices }),
      ...(!same(draft.login, base.login) && { login: draft.login }),
    }, JSON.parse(version)));
    setSaving(false);
    setErrors(result.ok ? {} : result.fields ?? {});
    if (!result.ok) return toastError(result.error);
    saved();
    toast("Definições da loja gravadas. Já estão no site.");
  };

  const { poke, login } = draft;
  const setLogin = (patch: Partial<typeof login>) => setDraft((d) => ({ ...d, login: { ...d.login, ...patch } }));
  const setPoke = (patch: Partial<typeof poke>) => setDraft((d) => ({ ...d, poke: { ...d.poke, ...patch } }));
  const free = { extraCents: 0 };
  const example = (poke.includedIngredients ?? 0) + 2;
  const phone = normalizePhone(draft.whatsapp);

  return (
    <div className={`${css.page} ${css.groups}`}>
      <Text size="title" as="h1">Loja</Text>

      <section className={css.stack} aria-label="Dias de entrega">
        <div className={css.header}><Text as="h2" size="lg" weight="medium">Dias de entrega</Text><Button size="sm" icon="calendarDays" href="/admin/agenda/disponibilidade">Mudar dias de entrega</Button></div>
        {delivery ? (
          <div className={css.tight}>
            <Text weight="medium">{delivery.weekdays}</Text>
            <Text>Até {delivery.capacity === 1 ? "1 encomenda" : `${delivery.capacity} encomendas`} por dia</Text>
            <Text>{delivery.cutoff}</Text>
            <Text>{delivery.next.length ? `Próximas entregas: ${delivery.next.join("; ")}.` : "Sem entregas nos próximos dois meses."}</Text>
          </div>
        ) : <Text className={css.error}>Sem dias de entrega. Ninguém consegue encomendar.</Text>}
      </section>

      <section className={css.stack} aria-label="Zonas de entrega">
        <div className={css.header}><Text as="h2" size="lg" weight="medium">Zonas de entrega</Text><Button ref={newZone} size="sm" icon="plus" onClick={() => setEditing({ kind: "zona", id: null })}>Nova zona</Button></div>
        <ItemListWithArchive list="zones" label="Zonas"
          empty={<EmptyState size="sm" icon="mapPin" title="Sem zonas" description="São os sítios onde entregas, cada um com a sua taxa. Sem zonas ninguém consegue encomendar."
            actions={<Button icon="plus" onClick={() => createFirst("zona", newZone)}>Nova zona</Button>} />}
          onEdit={(id) => setEditing({ kind: "zona", id })}
          items={zones.map((z) => ({ id: String(z.id), name: z.name, state: z.state, detail: <Text size="sm" tone="muted">{z.feeCents ? formatEuro(z.feeCents) : "Grátis"}</Text> }))} />
      </section>

      <fieldset ref={root} disabled={saving} className={`${css.fields} ${css.page} ${css.groups}`}>
        <section id="pokes" className={css.stack} aria-label="Pokes">
          <Text as="h2" size="lg" weight="medium">Pokes</Text>
          <Field label="Preço base" error={!!errors.pokeBase} hint={errors.pokeBase}><PriceInput value={poke.baseCents} onChange={(baseCents) => setPoke({ baseCents })} /></Field>
          <Field label="Ingredientes incluídos" error={!!errors.pokeIncluded} hint={errors.pokeIncluded}><NumberInput hideStepper min={0} max={50} value={poke.includedIngredients} onValueChange={(includedIngredients) => setPoke({ includedIngredients })} /></Field>
          <Field label="Preço de cada ingrediente a mais" error={!!errors.pokeExtra} hint={errors.pokeExtra}><PriceInput value={poke.extraIngredientCents} onChange={(extraIngredientCents) => setPoke({ extraIngredientCents })} /></Field>
          {poke.baseCents !== null && poke.includedIngredients !== null && poke.extraIngredientCents !== null && (
            <Text role="status">Poke com {example} ingredientes: <b>{formatEuro(pokePrice(poke.baseCents, { type: free, base: free, ingredients: Array(example).fill(free) }, { includedIngredients: poke.includedIngredients, extraIngredientCents: poke.extraIngredientCents }))}</b></Text>
          )}
        </section>

        <section className={css.stack} aria-label="WhatsApp">
          <Text as="h2" size="lg" weight="medium">WhatsApp</Text>
          <Field label="Número que recebe as encomendas" error={!!errors.whatsapp} hint={errors.whatsapp ?? "Por exemplo 911 832 176."}><Input type="tel" value={draft.whatsapp} onChange={(e) => setDraft((d) => ({ ...d, whatsapp: e.target.value }))} /></Field>
          {phone ? <div><Button size="sm" trailingIcon="arrowUpRight" href={whatsappUrl(phone)} {...external}>Testar número</Button></div> : <Text size="sm" className={css.error}>Este número não é válido.</Text>}
          {Object.entries(draft.messages).map(([key, text]) => (
            <MessageField key={key} name={key} value={text} error={errors[`messages.${key}`]} onChange={(value) => setDraft((d) => ({ ...d, messages: { ...d.messages, [key]: value } }))} />
          ))}
        </section>

        <section className={css.stack} aria-label="Avisos automáticos">
          <Text as="h2" size="lg" weight="medium">Avisos automáticos</Text>
          <Text size="sm" tone="muted">Só os recebe quem encomendou na loja depois de ligares o aviso. Tens 30 segundos para anular, e cada um sai uma única vez.</Text>
          {!live && <Banner color="warning" title="O WhatsApp não está ligado." description="Os avisos ficam simulados e nada é enviado." />}
          {(Object.keys(noticeTemplates) as NoticeKind[]).map((kind) => {
            const { title, setting } = noticeTemplates[kind];
            return (
              <div key={kind} className={css.tight}>
                <Switch label={title} description={noticeHints[kind]} checked={draft.notices[setting]} aria-invalid={!!errors.notices || undefined}
                  onChange={(e) => setDraft((d) => ({ ...d, notices: { ...d.notices, [setting]: e.target.checked } }))} />
                <Text size="sm" tone="muted">Exemplo:</Text>
                <div className={css.preview}>{renderNotice(kind, noticeParams(kind, exampleOrder, phone ?? "+351911111111"))}</div>
              </div>
            );
          })}
          {errors.notices && <Text className={css.error} role="alert">{errors.notices}</Text>}
          <Text size="sm" tone="muted">Estes textos são aprovados pela Meta e só mudam com uma nova aprovação. Por isso não se editam aqui.</Text>
        </section>

        <section className={css.stack} aria-label="Como se faz o pedido">
          <Text as="h2" size="lg" weight="medium">Como se faz o pedido</Text>
          <Radio name="modo" checked={login.mode === "livre"} onChange={() => setLogin({ mode: "livre" })} label="Pedido livre, enviado por WhatsApp"
            description="O cliente escreve o telemóvel, faz o pedido e envia a mensagem com o link." />
          <Radio name="modo" checked={login.mode === "confirmar"} onChange={() => setLogin({ mode: "confirmar" })} label="Confirmar o número antes de encomendar"
            description="Recebe primeiro um código por WhatsApp. Se o código falhar, encomenda na mesma e o pedido fica “Número por confirmar”." />
          {!codes && login.mode === "confirmar" && <Text size="sm">O envio de códigos está desligado, porque faltam as chaves. Até lá, funciona como pedido livre.</Text>}
        </section>

        <section className={css.stack} aria-label="Códigos por WhatsApp">
          <Text as="h2" size="lg" weight="medium">Códigos por WhatsApp</Text>
          <Text size="sm" tone="muted">Servem para o cliente entrar na loja e, se escolheres essa opção, para confirmar o número antes de encomendar.</Text>
          <Text>{codes ? codesText(codes) : "O envio está desligado: faltam as chaves. Os clientes entram com o link ou o código que lhes envias."}</Text>
          <Field label="Máximo de códigos por dia" error={!!errors.loginDaily} hint={errors.loginDaily ?? "Cada código tem um custo. Com 0 não se envia nenhum."}><NumberInput hideStepper min={0} max={5000} value={login.dailyCodes} onValueChange={(dailyCodes) => setLogin({ dailyCodes })} /></Field>
          <Field label="Indicativos permitidos" error={!!errors.loginCountries} hint={errors.loginCountries ?? "Separados por vírgulas, por exemplo 351, 34. Cada país tem outro preço, e o 1 abrange toda a América do Norte e parte das Caraíbas."}>
            <Input autoComplete="off" value={login.countries} onChange={(e) => setLogin({ countries: e.target.value })} />
          </Field>
        </section>
      </fieldset>

      <section className={css.stack} aria-label="Dietas e alergéneos">
        <div className={css.header}><Text as="h2" size="lg" weight="medium">Dietas e alergéneos</Text><Button ref={newDiet} size="sm" icon="plus" onClick={() => setEditing({ kind: "dieta", id: null })}>Nova dieta</Button></div>
        <Text size="sm" tone="muted">São os filtros da loja. Contam os pratos dos menus atuais e todo o catálogo; o que estiver por rever não aparece como seguro.</Text>
        <ItemListWithArchive list="diets" label="Dietas"
          empty={<EmptyState size="sm" icon="wheatOff" title="Sem dietas" description="Deixam cada cliente ver na loja só o que pode comer."
            actions={<Button icon="plus" onClick={() => createFirst("dieta", newDiet)}>Nova dieta</Button>} />}
          restoreTo="escondido" onEdit={(id) => setEditing({ kind: "dieta", id })}
          confirmState={async (item, state) => {
            const pending = pendingFor(item.id).length;
            return state !== "ativo" || !pending || confirm({
              title: `Ativar ${item.name}?`, description: `Ainda há ${pending} itens por rever. Até lá, a loja não os mostra como seguros para esta dieta.`, confirmLabel: "Ativar assim",
            });
          }}
          items={diets.map((d) => {
            const pending = pendingFor(d.key).length;
            return { id: d.key, name: d.name, state: d.state, detail: (
              <div className={css.row}><Text size="sm" tone="muted">{typeNames[d.type]}</Text>
                {pending > 0 && d.state !== "arquivado" && <Button size="sm" variant="flat" color="warning" onClick={() => setEditing({ kind: "rever", id: d.key })}>Por rever em {pending} itens<span className="visually-hidden">: {d.name}</span></Button>}</div>
            ) };
          })} />
      </section>

      <section className={css.stack} aria-label="Métodos de pagamento">
        <div className={css.header}><Text as="h2" size="lg" weight="medium">Pagamento</Text><Button ref={newPayment} size="sm" icon="plus" onClick={() => setEditing({ kind: "pagamento", id: null })}>Novo método</Button></div>
        <Text size="sm" tone="muted">Aparecem no site e são os que a equipa escolhe nos pedidos.</Text>
        <ItemListWithArchive list="paymentMethods" label="Métodos de pagamento"
          empty={<EmptyState size="sm" icon="wallet" title="Sem métodos de pagamento" description="Dizem ao cliente como pode pagar e à equipa como cobrou cada pedido."
            actions={<Button icon="plus" onClick={() => createFirst("pagamento", newPayment)}>Novo método</Button>} />}
          onEdit={(id) => setEditing({ kind: "pagamento", id })} items={payments.map((p) => ({ id: String(p.id), name: p.name, state: p.state }))} />
      </section>

      <SaveBar dirty={dirty} saving={saving} onSave={save} onDiscard={() => { discard(); setErrors({}); }} />

      {editing?.kind === "zona" && <ZoneDrawer zone={zones.find((z) => String(z.id) === editing.id)} onClose={close} />}
      {editing?.kind === "pagamento" && <PaymentDrawer payment={payments.find((p) => String(p.id) === editing.id)} onClose={close} />}
      {editing?.kind === "dieta" && <DietDrawer diet={diets.find((d) => d.key === editing.id)} onClose={close} />}
      {editing?.kind === "rever" && <ReviewDrawer diet={diets.find((d) => d.key === editing.id)!} items={pendingFor(editing.id!)} onClose={close} />}
    </div>
  );
}

function MessageField({ name, value, error, onChange }: { name: string; value: string; error?: string; onChange: (value: string) => void }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const { label, hint } = messageNames[name] ?? { label: `Mensagem: ${name}`, hint: "" };
  const problem = error && value.trim() ? templateError(name, value) ?? error : error ?? templateError(name, value);
  const insert = (variable: string) => {
    const area = input.current!;
    const [from, to] = [area.selectionStart, area.selectionEnd];
    const text = `{${variable}}`;
    onChange(value.slice(0, from) + text + value.slice(to));
    requestAnimationFrame(() => { area.focus(); area.setSelectionRange(from + text.length, from + text.length); });
  };
  const variables = messageVariables(name);
  const preview = fillTemplate(value, variables).split(/\*([^*\n]+)\*/);
  const required = requiredVariables[name];
  return (
    <div className={css.tight}>
      <Field label={label} error={!!problem} hint={problem ?? [hint, required && `Tem de incluir ${required.map((v) => `{${v}}`).join(" e ")}.`, "Texto entre *asteriscos* fica a negrito."].filter(Boolean).join(" ")}>
        <Textarea ref={input} value={value} maxLength={1000} onChange={(e) => onChange(e.target.value)} />
      </Field>
      <div className={css.row} role="group" aria-label={`Juntar à ${label.toLowerCase()}`}>
        {Object.keys(variables).map((v) => <Button key={v} size="sm" variant="outline" aria-label={`Juntar {${v}}`} onClick={() => insert(v)}>{`{${v}}`}</Button>)}
      </div>
      <Text size="sm" tone="muted">Exemplo:</Text>
      <div className={css.preview}>{preview.map((part, i) => <Fragment key={i}>{i % 2 ? <b>{part}</b> : part}</Fragment>)}</div>
    </div>
  );
}

function ZoneDrawer({ zone, onClose }: { zone?: Zone; onClose: () => void }) {
  const initial = { name: zone?.name ?? "", feeCents: zone?.feeCents ?? null };
  const [value, setValue] = useState(initial);
  return (
    <EditDrawer title={zone ? `Editar ${zone.name}` : "Nova zona"} dirty={!same(value, initial)} onClose={onClose}
      onSave={async () => { const result = await saveZone({ id: zone?.id ?? null, ...value }); if (result.ok) toast(`${value.name}: gravada.`); return result; }}>
      {(errors) => (
        <>
          <Field label="Nome" error={!!errors.name} hint={errors.name}><Input value={value.name} maxLength={80} onChange={(e) => setValue({ ...value, name: e.target.value })} /></Field>
          <Field label="Taxa de entrega" error={!!errors.fee} hint={errors.fee ?? (value.feeCents === 0 ? "Aparece como Grátis." : "Escreve 0 para ser grátis.")}><PriceInput value={value.feeCents} onChange={(feeCents) => setValue({ ...value, feeCents })} /></Field>
        </>
      )}
    </EditDrawer>
  );
}

function PaymentDrawer({ payment, onClose }: { payment?: Payment; onClose: () => void }) {
  const [name, setName] = useState(payment?.name ?? "");
  return (
    <EditDrawer title={payment ? `Editar ${payment.name}` : "Novo método"} dirty={name !== (payment?.name ?? "")} onClose={onClose}
      onSave={async () => { const result = await savePaymentMethod({ id: payment?.id ?? null, name }); if (result.ok) toast(`${name}: gravado.`); return result; }}>
      {(errors) => <Field label="Nome" error={!!errors.name} hint={errors.name}><Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>}
    </EditDrawer>
  );
}

function DietDrawer({ diet, onClose }: { diet?: Diet; onClose: () => void }) {
  const initial = { name: diet?.name ?? "", type: diet?.type ?? ("alergeneo" as const) };
  const [value, setValue] = useState<{ name: string; type: Diet["type"] }>(initial);
  return (
    <EditDrawer title={diet ? `Editar ${diet.name}` : "Nova dieta"} dirty={!same(value, initial)} onClose={onClose}
      onSave={async () => {
        const result = await saveDiet({ key: diet?.key ?? null, ...value });
        if (result.ok) toast(diet ? `${value.name}: gravada.` : `${value.name}: criada e escondida. Revê os itens e depois ativa-a.`);
        return result;
      }}>
      {(errors) => (
        <>
          <Field label="Nome no site" error={!!errors.name} hint={errors.name ?? "Por exemplo, Sem sésamo."}><Input value={value.name} maxLength={60} onChange={(e) => setValue({ ...value, name: e.target.value })} /></Field>
          <Field label="Grupo" error={!!errors.type}><Select block value={value.type} onChange={(e) => setValue({ ...value, type: e.target.value as Diet["type"] })} options={Object.entries(typeNames).map(([key, label]) => ({ value: key, label }))} /></Field>
          {!diet && <Text size="sm" tone="muted">Começa escondida, porque ainda ninguém disse que pratos e ingredientes são adequados.</Text>}
        </>
      )}
    </EditDrawer>
  );
}

/* Uma pergunta por item; os que ficarem sem resposta continuam por rever. */
function ReviewDrawer({ diet, items: current, onClose }: { diet: Diet; items: Classifiable[]; onClose: () => void }) {
  const [items] = useState(current); // a lista não encolhe enquanto se responde
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const total = Object.keys(answers).length;
  return (
    <EditDrawer title={`${diet.name}: rever itens`} dirty={total > 0} saveLabel={total ? `Gravar ${total}` : "Gravar"} onClose={onClose}
      onSave={async () => {
        const list = items.flatMap((i): DietAnswer[] => { const a = answers[`${i.list}-${i.id}`]; return a ? [{ list: i.list, id: i.id, suitable: a === "sim" }] : []; });
        const result = await classifyDiet(diet.key, list);
        if (result.ok) toast(`${list.length === 1 ? "1 item revisto" : `${list.length} itens revistos`}.`);
        return result;
      }}>
      {() => (
        <>
          <Text>Cada item é adequado para “{diet.name}”? Podes responder só a alguns e continuar depois.</Text>
          <Badge variant="flat">{total} de {items.length} respondidos</Badge>
          {items.map((i) => {
            const key = `${i.list}-${i.id}`;
            return (
              <div key={key} className={css.tight}>
                <Text weight="medium" className={css.wrap}>{i.name} <Text as="span" size="sm" tone="muted">{i.where}</Text></Text>
                <Segmented aria-label={i.name} block value={answers[key] ?? ""} onChange={(a) => setAnswers((all) => ({ ...all, [key]: a }))} items={[{ value: "sim", label: "Adequado" }, { value: "nao", label: "Não adequado" }]} />
              </div>
            );
          })}
        </>
      )}
    </EditDrawer>
  );
}
