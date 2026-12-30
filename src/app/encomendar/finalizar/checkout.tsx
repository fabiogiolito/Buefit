"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition } from "react";
import { Banner, Button, Calendar, Checkbox, Collapsible, Field, Input, PhoneInput, Text, Textarea } from "uizg";
import { settle } from "@/lib/credits";
import { isWeekly, lineKey, menuDaysText, resolveCart, type ShopData, type ShopZone } from "@/lib/cart";
import { formatDate } from "@/lib/dates";
import type { DeliveryDay } from "@/lib/delivery";
import { inPeriod } from "@/lib/menu";
import { formatEuro, whatsappUrl } from "@/lib/format";
import { formatPhone, normalizePhone } from "@/lib/phone";
import type { Me } from "@/server/customer";
import { CartNotices, removeWeekly, useCart, ZoneSelect } from "../cart-panel";
import { CodeLogin } from "../code-login";
import { LeaveButton } from "../customer-bar";
import { MenuClosed } from "../panels";
import { PhoneLogin } from "../phone-login";
import { attemptKey, cart, checkoutDraft, clearAttempt, customer, lastOrder, useHydrated, zoneChoice } from "../store";
import { LinePrice, Totals } from "../totals";
import { submitOrder } from "./actions";
import styles from "../encomendar.module.css";

/* O calendário trabalha com a data local do browser; nós com texto AAAA-MM-DD. */
const toLocal = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const toText = (d: Date) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");

type FieldName = "date" | "phone" | "name" | "address" | "zone";
const ORDER: FieldName[] = ["date", "phone", "name", "address", "zone"];

type Props = {
  shop: ShopData; zones: ShopZone[]; days: DeliveryDay[]; whatsapp: string; note: string;
  credits: boolean; // há clientes com saldo; não diz quais
  me: Me | null;
  confirm: boolean; // a loja pede para confirmar o número antes de encomendar
  notices: "ligados" | "parados" | null; // avisos do pedido por WhatsApp; parados: foi este cliente que pediu
};

function focusField(form: HTMLFormElement | null, name: FieldName) {
  const field = form?.querySelector(`[data-field="${name}"]`);
  const control = field?.querySelector<HTMLElement>(name === "date" ? '[data-date][tabindex="0"], [role=alert] button' : name === "phone" ? "input[type=tel], input[autocomplete=one-time-code]" : "input, select, textarea");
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
  const [fresh, setFresh] = useState<{ over: DeliveryDay[]; data: Partial<Props> } | null>(null);
  const { shop, zones, days, whatsapp, note, credits, me, confirm, notices } = { ...props, ...(fresh?.over === props.days ? fresh.data : null) };
  const current = useCart(shop, zones, days);
  const contact = customer.use();
  const { date, notes } = checkoutDraft.use();
  const setDate = (value: string | null) => checkoutDraft.set({ ...checkoutDraft.get(), date: value });
  const [creditsOf, setCreditsOf] = useState<string | null>(null); // a escolha é de um cliente: mudar de sessão desliga-a
  const useCredits = !!me && me.balanceCents > 0 && creditsOf === me.id;
  const [skipped, setSkipped] = useState(false); // continua sem confirmar o número
  const [tried, setTried] = useState(false);
  const [refused, setRefusal] = useState<{ title: string; description?: string; oldTotalCents?: number; of?: string | null } | null>(null);
  const [dayGone, setDayGone] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const dayText = useId();

  /* Depois de o código estar certo, o foco vai para o primeiro campo por preencher ou para quem está identificado. Nunca para o
     botão de confirmar: um Enter repetido enviava o pedido sem se ver o total. Vê-se no que está no ecrã,
     porque a ficha acabou de preencher os campos vazios. */
  const entering = useRef(false);
  const myId = me?.id;
  const refusal = refused?.of === undefined || refused.of === (myId ?? null) ? refused : null; // sair ou entrar tira o aviso dos preços de antes
  useEffect(() => {
    if (!myId || !entering.current) return;
    entering.current = false;
    requestAnimationFrame(() => {
      const root = form.current;
      const empty = ORDER.find((name) => name === "date" ? !root?.querySelector("[data-chosen]") : name !== "phone" && !root?.querySelector<HTMLInputElement>(`[data-field="${name}"] :is(input, select)`)?.value.trim());
      if (empty) focusField(form.current, empty);
      else root?.querySelector<HTMLElement>("[data-identified]")?.focus();
    });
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
    setCreditsOf(null);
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
  const chosen = available.some((d) => d.date === date) ? date : null;
  const problems: Partial<Record<FieldName, string>> = {
    date: chosen ? undefined : current.menuClosed ? "Remove os itens do menu da semana para escolheres o dia." : (dayGone ?? "Escolhe o dia de entrega."),
    name: contact.name.trim() ? undefined : "Escreve o teu nome.",
    phone: mustConfirm ? "Confirma o teu número para continuares." : phone ? undefined : contact.phone ? "Este número não parece estar completo." : "Escreve o teu telemóvel.",
    address: contact.address.trim() ? undefined : "Escreve a morada de entrega.",
    zone: current.zone ? undefined : "Escolhe a zona de entrega.",
  };
  const errors = tried ? problems : { date: dayGone && !chosen ? dayGone : undefined };
  const totalCents = current.totals.totalCents + (current.zone?.feeCents ?? 0);
  const normalCents = joined ? resolveCart(current.saved, { ...shop, discountPercent: 0 }).totals.totalCents + (current.zone?.feeCents ?? 0) : totalCents;
  const missingCents = me ? settle({ totalCents, creditCents: 0, receivedCents: 0 }, { active: true, draw: true, balanceCents: me.balanceCents }).dueCents : 0;

  const submit = (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (pending) return;
    setTried(true);
    setRefusal(null);
    const first = ORDER.find((name) => problems[name]);
    if (first) return void requestAnimationFrame(() => focusField(form.current, first));
    if (current.missing.length) return setRefusal({ title: "Há itens que já não estão disponíveis", description: "Remove-os do resumo para continuar." });

    const saved = cart.get();
    const content = {
      entries: saved.map(({ ref, quantity }) => ({ ref, quantity })), date: chosen!, name: contact.name.trim(), phone: phone!,
      address: contact.address.trim(), zoneId: current.zone!.id, notes: notes.trim(), unconfirmed: skipped, useCredits, seenCustomerId: me?.id ?? null, seenTotalCents: totalCents,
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
        lastOrder.set({ lines: saved });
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
          const outside = menu && saved.some((line) => isWeekly(line.ref)) && !inPeriod(content.date, menu);
          setFresh({ over: props.days, data: { ...(fresh?.over === props.days && fresh.data), days: result.days, shop: result.shop } });
          setDate(null);
          setDayGone(outside ? "Esse dia fica fora das datas do menu da semana. Escolhe outro." : reason === "cheio" ? "Esse dia acabou de ficar cheio. Escolhe outro." : "Esse dia já não está disponível. Escolhe outro.");
          requestAnimationFrame(() => focusField(form.current, "date"));
          break;
        }
        case "catalogo": {
          const { shop, zones } = result;
          setFresh({ over: props.days, data: { ...(fresh?.over === props.days && fresh.data), shop, zones } });
          setRefusal({ title: "A encomenda mudou entretanto", oldTotalCents: totalCents, of: myId ?? null });
          if (result.shop.discountPercent !== props.shop.discountPercent) router.refresh(); // a equipa mudou o desconto: a saudação também muda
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

  return (
    <form ref={form} className={styles.columns} onSubmit={submit} noValidate>
      <div className={styles.form}>
        <section className={styles.box}>
          <fieldset className={styles.day} data-field="date" aria-describedby={dayText}>
            <legend>Dia de entrega</legend>
            {current.menuClosed ? <MenuClosed actions={<Button size="sm" onClick={removeWeekly}>Remover itens do menu</Button>} /> : <>
            {current.weekly && <Text size="sm">Tens itens do menu da semana. <b>{menuDaysText(days, shop.menu)}</b>. Para outro dia, tira-os da encomenda.</Text>}
            <Calendar locale="pt-PT" weekStartsOn={1} min={toLocal(available[0].date)} max={toLocal(days[days.length - 1].date)} value={chosen ? toLocal(chosen) : null}
              isDateDisabled={(d) => !available.some((day) => day.date === toText(d))} onChange={(d) => { setDate(toText(d)); setDayGone(null); }} />
            </>}
            <div id={dayText} aria-live="polite">
              {chosen ? <p data-chosen><b>Entrega {formatDate(chosen)}</b></p> : errors.date ? <p className={styles.error}>{errors.date}</p> : !current.menuClosed && <Text size="sm" tone="muted">Os dias apagados estão {current.weekly && "fora das datas do menu, "}cheios, fechados ou já não dão tempo.</Text>}
            </div>
          </fieldset>
        </section>

        <section className={styles.box}>
          <h2>Os teus dados</h2>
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
          {!me && (
            <Collapsible title="Tens um código de cliente?">
              <CodeLogin whatsapp={whatsapp} onEntered={() => { entering.current = true; }} />
            </Collapsible>
          )}
          <div data-field="name"><Field label="Nome" error={!!errors.name} hint={errors.name}>
            <Input autoComplete="name" required maxLength={80} value={contact.name} onChange={(e) => customer.set({ ...contact, name: e.target.value })} />
          </Field></div>
          <div data-field="address"><Field label="Morada" error={!!errors.address} hint={errors.address}>
            <Input autoComplete="street-address" required maxLength={200} value={contact.address} onChange={(e) => customer.set({ ...contact, address: e.target.value })} />
          </Field></div>
          <div data-field="zone"><ZoneSelect zones={zones} current={current} error={errors.zone} /></div>
          <Field label="Notas (opcional)" hint="Diz-nos aqui se tens alergias ou restrições alimentares.">
            <Textarea maxLength={500} value={notes} onChange={(e) => checkoutDraft.set({ ...checkoutDraft.get(), notes: e.target.value })} />
          </Field>
        </section>

        {me ? me.balanceCents > 0 && (
          <section className={styles.box}>
            <h2>Pagamento</h2>
            <Checkbox checked={useCredits} onChange={(e) => setCreditsOf(e.target.checked ? me.id : null)} label="Pagar com os meus créditos"
              description={`Tens ${formatEuro(me.balanceCents)}. ${missingCents ? `Faltam ${formatEuro(missingCents)}, que combinamos por WhatsApp` : "Cobre o pedido todo"}. Descontamos quando confirmarmos o pedido.`} />
          </section>
        ) : credits && (
          <section className={styles.box}>
            <h2>Pagamento</h2>
            {/* Igual para todos: não reage ao telemóvel nem diz quem tem saldo. */}
            <Text>{`Tens créditos? Para os usares, ${confirm ? "confirma o teu número ou " : ""}usa o teu código de cliente em “Os teus dados”, ou diz-nos por WhatsApp.`}</Text>
          </section>
        )}
      </div>

      <div className={styles.form}>
        <section className={styles.box}>
          <h2>Resumo</h2>
          <CartNotices current={current} />
          <ul className={styles.lines}>
            {current.saved.map((line) => {
              const now = current.lines.find((l) => l.key === lineKey(line.ref));
              return now ? (
                <li key={now.key}>
                  <div className={styles.lineTop}><p>{now.quantity} × <b>{now.name}</b>{now.sizeName && ` (${now.sizeName})`}</p><LinePrice line={now} /></div>
                  {now.description && <p className={styles.lineText}>{now.description}</p>}
                </li>
              ) : (
                <li key={lineKey(line.ref)} className={styles.gone}>
                  <div className={styles.lineTop}><b>{line.seen.name}</b>
                    <Button size="sm" variant="ghost" aria-label={`Remover ${line.seen.name}`} onClick={() => cart.set(cart.get().filter((l) => lineKey(l.ref) !== lineKey(line.ref)))}>Remover</Button>
                  </div>
                  <p className={styles.goneText}>Já não está disponível</p>
                </li>
              );
            })}
          </ul>
          <Button href="/encomendar" variant="ghost" icon="arrowLeft">Alterar a encomenda</Button>
        </section>
        <div className={styles.submit}>
          {refusal && <Banner color="danger" title={refusal.title} description={refusal.oldTotalCents === undefined ? refusal.description
            : <>{refusal.oldTotalCents !== totalCents && <>O total passou de {formatEuro(refusal.oldTotalCents)} para <b>{formatEuro(totalCents)}</b>. </>}Revê o resumo e confirma outra vez.</>} />}
          {joined && !refusal && <Banner color="success" title={`Tens ${shop.discountPercent}% de desconto.`} description={normalCents !== totalCents && <>O total passou de {formatEuro(normalCents)} para <b>{formatEuro(totalCents)}</b>.</>} />}
          <Totals {...current.totals} feeCents={current.zone?.feeCents ?? null} />
          {notices && <Text size="sm">{notices === "ligados" ? "Ao confirmar, aceitas receber da Bué FIT! os avisos deste pedido por WhatsApp. Podes parar quando quiseres."
            : "Não recebes avisos por WhatsApp. Para voltar a receber, fala connosco."}</Text>}
          <Button type="submit" variant="fill" color="primary" size="lg" block disabled={pending}>{pending ? "A registar…" : "Confirmar pedido"}</Button>
          <Text size="sm" tone="muted">{note}</Text>
        </div>
      </div>
    </form>
  );
}
