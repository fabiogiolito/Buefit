"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition } from "react";
import { Banner, Button, Choice, Confirmer, Divider, Field, Input, PhoneInput, Text, Textarea } from "uizg";
import { settle } from "@/lib/credits";
import { isWeekly, menuDaysText, resolveCart, type ShopData, type ShopZone } from "@/lib/cart";
import { fullDate } from "@/lib/dates";
import type { DeliveryDay } from "@/lib/delivery";
import { inPeriod } from "@/lib/menu";
import { formatEuro, whatsappUrl } from "@/lib/format";
import { formatPhone, normalizePhone } from "@/lib/phone";
import type { Me } from "@/server/customer";
import { removeWeekly, useCart, ZoneSelect } from "../cart-panel";
import { CodeLogin } from "../code-login";
import { LeaveButton } from "../customer-bar";
import { MenuClosed } from "../panels";
import { PhoneLogin } from "../phone-login";
import { attemptKey, cart, checkoutDraft, clearAttempt, customer, lastOrder, useHydrated, zoneChoice } from "../store";
import type { Method } from "@/server/orders";
import { submitOrder } from "./actions";
import { AddressPicker } from "./addresses";
import { Summary } from "./summary";
import styles from "../encomendar.module.css";
import css from "./finalizar.module.css";

type FieldName = "date" | "phone" | "name" | "address" | "zone" | "method" | "rest";
const ORDER: FieldName[] = ["date", "phone", "name", "address", "zone", "method", "rest"];

type Props = {
  shop: ShopData; zones: ShopZone[]; payments: Method[]; days: DeliveryDay[]; whatsapp: string; note: string;
  credits: boolean; // há clientes com saldo; não diz quais
  me: Me | null;
  confirm: boolean; // a loja pede para confirmar o número antes de encomendar
  notices: "ligados" | "parados" | null; // avisos do pedido por WhatsApp; parados: foi este cliente que pediu
};

function focusField(form: HTMLFormElement | null, name: FieldName) {
  const field = form?.querySelector(`[data-field="${name}"]`);
  const control = field?.querySelector<HTMLElement>(name === "date" ? "input, button" : name === "phone" ? "input[type=tel], input[autocomplete=one-time-code]" : "input:not(:disabled), select, textarea");
  (control ?? field)?.scrollIntoView({ block: "center" });
  control?.focus({ preventScroll: true });
}

export function Checkout(props: Props) {
  // O carrinho está no browser: antes da hidratação não se sabe se está vazio.
  return useHydrated() ? <CheckoutForm {...props} /> : <div className={styles.skeleton} role="status" aria-label="A carregar" />;
}

function CheckoutForm(props: Props) {
  const router = useRouter();
  /* Quando o servidor recusa, devolve os dados atuais: usam-se em vez dos da página, que podem estar em cache.
     Valem até a página receber dados novos. */
  const [fresh, setFresh] = useState<{ over: DeliveryDay[]; data: Partial<Props> & { balanceCents?: number } } | null>(null);
  const { shop, zones, payments, days, whatsapp, note, credits, me, confirm, notices, balanceCents = props.me?.balanceCents ?? 0 }: Props & { balanceCents?: number } = { ...props, ...(fresh?.over === props.days ? fresh.data : null) };
  const renew = (data: NonNullable<typeof fresh>["data"]) => setFresh({ over: props.days, data: { ...(fresh?.over === props.days && fresh.data), ...data } });
  const current = useCart(shop, zones, days);
  const contact = customer.use();
  const draft = checkoutDraft.use();
  const setDraft = (change: Partial<typeof draft>) => checkoutDraft.set({ ...checkoutDraft.get(), ...change });
  const useCredits = !!me && balanceCents > 0 && draft.method === "creditos";
  const [editing, setEditing] = useState<string | null>(null); // a morada por gravar
  const [skipped, setSkipped] = useState(false); // continua sem confirmar o número
  const [tried, setTried] = useState(false);
  const [refused, setRefusal] = useState<{ title: string; description?: string; oldTotalCents?: number; of?: string | null } | null>(null);
  const [dayGone, setDayGone] = useState<string | null>(null);
  const [payGone, setPayGone] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const dayText = useId();
  const payText = useId();
  const restText = useId();

  /* Depois de o código estar certo, o foco vai para quem está identificado, acima dos dados que se preencheram.
     Nunca para o botão de confirmar: um Enter repetido enviava o pedido sem se ver o total. */
  const entering = useRef(false);
  const myId = me?.id;
  const refusal = refused?.of === undefined || refused.of === (myId ?? null) ? refused : null; // sair ou entrar tira o aviso dos preços de antes
  useEffect(() => {
    if (!myId || !entering.current) return;
    entering.current = false;
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[data-identified]")?.focus());
  }, [myId]);

  /* Quem entrou com esta página já aberta viu o total a preços normais: diz-se quanto mudou. `openedAs` é a sessão com que ela abriu. */
  const [openedAs, setOpenedAs] = useState(myId);
  if (!myId && openedAs) setOpenedAs(undefined);
  const joined = !!myId && myId !== openedAs && shop.discountPercent > 0;

  /* O Next guarda a página escondida: a encomenda seguinte começa do início. */
  const done = useRef(false);
  useLayoutEffect(() => () => {
    if (!done.current) return;
    done.current = false;
    setSent(false);
    setEditing(null);
    setSkipped(false);
    setTried(false);
    setRefusal(null);
  }, []);

  if (sent) return <Text size="lg" role="status">Pedido registado. A abrir a confirmação…</Text>;
  if (!current.saved.length) {
    return (
      <div className={styles.empty}>
        <Text size="lg">A tua encomenda está vazia.</Text>
        <Button href="/encomendar" variant="fill" color="primary">Escolher itens</Button>
      </div>
    );
  }

  const contactLink = (text: string) => whatsapp && <Button href={whatsappUrl(whatsapp)} {...{ target: "_blank", rel: "noreferrer" }}>{text}</Button>;
  if (!days.some((d) => d.available)) {
    return (
      <Banner color="warning" title="Não há dias de entrega disponíveis" description="Os próximos dias estão cheios ou fechados. Fala connosco para combinar. A tua encomenda fica guardada." actionsPosition="bottom"
        actions={<>{contactLink("Falar no WhatsApp")}<Button href="/encomendar" variant="ghost">Voltar à encomenda</Button></>} />
    );
  }

  const phone = me?.phone ?? normalizePhone(contact.phone);
  const mustConfirm = confirm && !me && !skipped;
  const available = current.days;
  const chosen = available.find((d) => d.date === draft.date)?.date ?? (available.length === 1 && !dayGone ? available[0].date : null); // um dia que mudou escolhe-se sempre à mão
  const saved = me && (me.addresses.find((a) => a.id === draft.address) ?? me.addresses[0]); // a primeira é a padrão
  const zone = saved ? zones.find((z) => z.id === saved.zoneId) ?? null : current.zone;
  const totalCents = current.totals.totalCents + (zone?.feeCents ?? 0);
  const missingCents = settle({ totalCents, creditCents: 0, receivedCents: 0 }, { active: true, draw: true, balanceCents }).dueCents;
  const methodId = payments.find((m) => String(m.id) === (useCredits ? missingCents > 0 && draft.rest : draft.method))?.id ?? null;
  const needsMethod = payments.length > 0 && methodId === null;
  const problems: Partial<Record<FieldName, string>> = {
    date: chosen ? undefined : current.menuClosed ? "Remove os itens do menu da semana para escolheres o dia." : (dayGone ?? "Escolhe o dia de entrega."),
    name: contact.name.trim() ? undefined : "Escreve o teu nome.",
    phone: mustConfirm ? "Confirma o teu número para continuares." : phone ? undefined : contact.phone ? "Este número não parece estar completo." : "Escreve o teu telemóvel.",
    address: saved ? (zone ? undefined : "Já não entregamos na zona desta morada, ou falta escolhê-la. Edita a morada ou escolhe outra.") : contact.address.trim() ? undefined : "Escreve a morada de entrega.",
    zone: saved || zone ? undefined : "Escolhe a zona de entrega.",
    method: !useCredits && needsMethod ? payGone ?? "Escolhe como queres pagar." : undefined,
    rest: useCredits && missingCents > 0 && needsMethod ? payGone ?? "Escolhe como queres pagar o que falta." : undefined,
  };
  const errors = tried ? problems : { date: dayGone && !chosen ? dayGone : undefined };
  const normalCents = joined ? resolveCart(current.saved, { ...shop, discountPercent: 0 }).totals.totalCents + (zone?.feeCents ?? 0) : totalCents;

  const submit = (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (pending) return;
    setTried(true);
    setRefusal(null);
    const first = ORDER.find((name) => problems[name]);
    if (first) return void requestAnimationFrame(() => focusField(form.current, first));
    if (current.missing.length) return setRefusal({ title: "Há itens que já não estão disponíveis", description: "Remove-os do resumo para continuar." });

    if (editing) {
      setRefusal({ title: "Tens uma morada por gravar", description: "Grava-a ou cancela para continuar." });
      return form.current?.querySelector<HTMLElement>("[data-address-editor] input")?.focus();
    }

    const lines = cart.get();
    const content = {
      entries: lines.map(({ ref, quantity }) => ({ ref, quantity })), date: chosen!, name: contact.name.trim(), phone: phone!,
      address: saved?.address ?? contact.address.trim(), zoneId: zone!.id, notes: draft.notes.trim(), unconfirmed: skipped, methodId, useCredits, seenCustomerId: me?.id ?? null, seenTotalCents: totalCents,
    };
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof submitOrder>>;
      try {
        result = await submitOrder({ key: attemptKey(JSON.stringify(content)), ...content, notices: notices === "ligados" }); // os avisos ficam fora da chave: mudarem não faz outro pedido
      } catch {
        result = { ok: false, reason: "erro" };
      }
      if (result.ok) {
        done.current = true;
        setSent(true);
        setOpenedAs(myId);
        lastOrder.set({ lines, menu: shop.menu });
        zoneChoice.set(String(content.zoneId));
        cart.set([]);
        checkoutDraft.set(null);
        clearAttempt();
        router.replace(`/pedido/${result.token}?novo=1`);
        return;
      }
      switch (result.reason) {
        case "dia": {
          const reason = result.days.find((d) => d.date === chosen)?.reason;
          const { menu } = result.shop;
          const outside = menu && lines.some((line) => isWeekly(line.ref)) && !inPeriod(content.date, menu);
          renew({ days: result.days, shop: result.shop });
          setDraft({ date: null });
          setDayGone(outside ? "Esse dia fica fora das datas do menu da semana. Escolhe outro." : reason === "cheio" ? "Esse dia acabou de ficar cheio. Escolhe outro." : "Esse dia já não está disponível. Escolhe outro.");
          requestAnimationFrame(() => focusField(form.current, "date"));
          break;
        }
        case "catalogo": {
          const { shop, zones } = result;
          renew({ shop, zones });
          setRefusal({ title: "A encomenda mudou entretanto", oldTotalCents: totalCents, of: myId ?? null });
          if (result.shop.discountPercent !== props.shop.discountPercent) router.refresh(); // a equipa mudou o desconto: a saudação também muda
          break;
        }
        case "pagamento": {
          const left = result.balanceCents ?? 0;
          const both = useCredits && left > 0;
          renew({ payments: result.methods, balanceCents: left });
          setDraft({ method: both ? "creditos" : "", rest: "" });
          setPayGone(methodId === null ? "O teu saldo de créditos mudou. Escolhe como queres pagar." : "Essa forma de pagamento já não está disponível. Escolhe outra.");
          requestAnimationFrame(() => focusField(form.current, both ? "rest" : "method"));
          break;
        }
        case "confirmar":
          setSkipped(false);
          setRefusal({ title: "Falta confirmar o teu número.", description: "É em “Os teus dados”. O que escreveste continua lá." });
          router.refresh();
          break;
        case "cliente":
          setRefusal({ title: "A tua sessão mudou entretanto.", oldTotalCents: totalCents });
          router.refresh();
          break;
        case "limite":
          setRefusal({ title: "Demasiados pedidos seguidos", description: "Espera um pouco e tenta de novo, ou fala connosco pelo WhatsApp." });
          break;
        case "invalido":
          setRefusal({ title: "Há dados que não conseguimos ler", description: "Confirma os campos e tenta de novo." });
          break;
        case "erro":
          setRefusal({ title: "Não conseguimos confirmar o registo.", description: "Tenta de novo, não vai duplicar." });
      }
    });
  };

  const methodChoices = (name: "method" | "rest", value: string) => payments.map((m) => (
    <Choice key={m.id} type="radio" name={name} checked={value === String(m.id)} onChange={() => { setDraft({ [name]: String(m.id) }); setPayGone(null); }} title={m.name} />
  ));

  return (
    <>
      <form ref={form} className={css.columns} onSubmit={submit} noValidate>
        <Summary current={current} zone={zone} totalCents={totalCents} />
        <div className={css.form}>
          <section className={styles.box} data-field="date">
            <fieldset className={css.group} aria-describedby={dayText}>
              <legend className={css.title}>Dia de entrega</legend>
              {current.menuClosed ? <MenuClosed actions={<Button size="sm" onClick={removeWeekly}>Remover itens do menu</Button>} /> : (
                <>
                  {current.weekly && <Text size="sm">Tens itens do menu da semana. <b>{menuDaysText(days, shop.menu)}</b>.</Text>}
                  <div className={css.options}>
                    {available.map((d) => <Choice key={d.date} type="radio" name="dia" data-date={d.date} checked={d.date === chosen} onChange={() => { setDraft({ date: d.date }); setDayGone(null); }} title={fullDate(d.date)} />)}
                  </div>
                </>
              )}
              <div id={dayText} role="status">{errors.date && <p className={styles.error}>{errors.date}</p>}</div>
            </fieldset>
          </section>

          <section className={styles.box}>
            <h2>Os teus dados</h2>
            {!me && <>
              <CodeLogin optional whatsapp={whatsapp} onEntered={() => { entering.current = true; }} />
              <Divider spacing="sm">ou preenche manualmente</Divider>
            </>}
            <div data-field="phone">
              {me ? (
                <div className={styles.confirmed}>
                  <p data-identified tabIndex={-1}>Entraste com o número <b className={styles.nowrap}>{formatPhone(me.phone)}</b></p>
                  <LeaveButton />
                </div>
              ) : mustConfirm ? (
                <PhoneLogin problem={errors.phone} whatsapp={whatsapp} onEntered={() => { entering.current = true; }}
                  onSkip={() => { setSkipped(true); requestAnimationFrame(() => focusField(form.current, "phone")); }} />
              ) : (
                <Field label="Telemóvel" error={!!errors.phone} hint={errors.phone ?? (confirm ? "Vamos confirmar o teu número por WhatsApp quando tratarmos do pedido." : undefined)}>
                  <PhoneInput defaultCountry="PT" required value={contact.phone} onChange={(value) => customer.set({ ...contact, phone: value })} />
                </Field>
              )}
            </div>
            <div data-field="name"><Field label="Nome" error={!!errors.name} hint={errors.name}>
              <Input autoComplete="name" required maxLength={80} value={contact.name} onChange={(e) => customer.set({ ...contact, name: e.target.value })} />
            </Field></div>
            {me && saved ? (
              <div data-field="address">
                <AddressPicker addresses={me.addresses} zones={zones} chosen={saved} error={errors.address} editing={editing} onEditing={setEditing}
                  onChoose={(id, zoneId) => { setDraft({ address: id }); if (zoneId) zoneChoice.set(String(zoneId)); }} />
              </div>
            ) : (
              <>
                <div data-field="address"><Field label="Morada" error={!!errors.address} hint={errors.address}>
                  <Input autoComplete="street-address" required maxLength={500} value={contact.address} onChange={(e) => customer.set({ ...contact, address: e.target.value })} />
                </Field></div>
                <div data-field="zone"><ZoneSelect zones={zones} current={current} error={errors.zone} /></div>
              </>
            )}
            <Field label="Notas (opcional)" hint="Diz-nos aqui se tens alergias ou restrições alimentares.">
              <Textarea maxLength={500} value={draft.notes} onChange={(e) => setDraft({ notes: e.target.value })} />
            </Field>
          </section>

          <section className={styles.box}>
            <h2>Pagamento</h2>
            <fieldset className={css.group} data-field="method" aria-describedby={payText}>
              <legend>Como queres pagar?</legend>
              {!payments.length && <Text size="sm">Combinamos o pagamento por WhatsApp.</Text>}
              <div className={css.options}>
                {methodChoices("method", draft.method)}
                {(me || credits) && ( // sem sessão é igual para todos: não reage ao telemóvel nem diz quem tem saldo
                  <Choice type="radio" name="method" disabled={!balanceCents} checked={useCredits} onChange={() => { setDraft({ method: "creditos" }); setPayGone(null); }} title="Créditos Bué FIT!"
                    description={!me ? "Usa o teu código de cliente para pagares com créditos" : !balanceCents ? "Não tens créditos"
                      : `Tens ${formatEuro(balanceCents)}. ${missingCents ? `Faltam ${formatEuro(missingCents)}.` : "Cobre o pedido todo."} Descontamos quando confirmarmos o pedido.`} />
                )}
              </div>
              <div id={payText} role="status">{errors.method && <p className={styles.error}>{errors.method}</p>}</div>
            </fieldset>
            {useCredits && missingCents > 0 && payments.length > 0 && (
              <fieldset className={css.group} data-field="rest" aria-describedby={restText}>
                <legend>Como queres pagar os {formatEuro(missingCents)} que faltam?</legend>
                <div className={css.options}>{methodChoices("rest", draft.rest)}</div>
                <div id={restText} role="status">{errors.rest && <p className={styles.error}>{errors.rest}</p>}</div>
              </fieldset>
            )}
          </section>

          <div className={css.submit}>
            {refusal && <Banner color="danger" title={refusal.title} description={refusal.oldTotalCents === undefined ? refusal.description
              : <>{refusal.oldTotalCents !== totalCents && <>O total passou de {formatEuro(refusal.oldTotalCents)} para <b>{formatEuro(totalCents)}</b>. </>}Revê o resumo e confirma outra vez.</>} />}
            {joined && !refusal && <Banner color="success" title={`Tens ${shop.discountPercent}% de desconto.`} description={normalCents !== totalCents && <>O total passou de {formatEuro(normalCents)} para <b>{formatEuro(totalCents)}</b>.</>} />}
            <dl className={styles.totals} data-cart-totals><div className={styles.grand}><dt>{zone ? "Total" : "Total sem entrega"}</dt><dd>{formatEuro(totalCents)}</dd></div></dl>
            {notices && <Text size="sm">{notices === "ligados" ? "Ao confirmar, aceitas receber da Bué FIT! os avisos deste pedido por WhatsApp. Podes parar quando quiseres."
              : "Não recebes avisos por WhatsApp. Para voltar a receber, fala connosco."}</Text>}
            <Button type="submit" variant="fill" color="primary" size="lg" block disabled={pending}>{pending ? "A registar…" : "Confirmar pedido"}</Button>
            <Text size="sm" tone="muted">{note}</Text>
          </div>
        </div>
      </form>
      <Confirmer />
    </>
  );
}
