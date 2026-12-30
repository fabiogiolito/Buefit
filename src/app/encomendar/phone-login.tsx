"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Field, OneTimeCodeInput, PhoneInput, Text } from "uizg";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { confirmCode, requestCode, type ConfirmResult, type RequestResult } from "./login-actions";
import { CODE_LIFE, customer, pendingCode, startCode } from "./store";
import styles from "./encomendar.module.css";

const RESEND = 60; // segundos até se poder pedir outro
const LATE = 30; // segundos até se propor continuar sem confirmar

const errors: Record<Extract<RequestResult | ConfirmResult, { ok: false }>["reason"], string> = {
  errado: "Código errado. Usa o da mensagem mais recente.",
  expirado: "Este código já não serve. Pede outro.",
  limite: "Já enviámos vários códigos. Tenta mais tarde ou continua sem confirmar.",
  pais: "Ainda não enviamos códigos para este país. Podes continuar sem confirmar.",
  falha: "Não conseguimos enviar o código. Tenta outra vez ou continua sem confirmar.",
  invalido: "Este número não parece estar completo.",
};
const CONFIRM_FAILED = "Não conseguimos confirmar o código. Tenta outra vez ou continua sem confirmar.";

/* O Enter faz o passo seguinte daqui, sem submeter a encomenda. */
export function isEnter(e: React.KeyboardEvent): boolean {
  if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return false;
  e.preventDefault();
  return true;
}

type Props = {
  problem?: string; // o que falta, dito por quem submete o formulário
  whatsapp: string;
  onEntered: () => void; // código certo: a página já vem a caminho com o cliente
  onSkip: () => void;
  skipLabel?: string;
};

/* Telemóvel e código por WhatsApp, ao finalizar e em /login. Não tem <form>: vive dentro do de finalizar. */
export function PhoneLogin({ problem, whatsapp, onEntered, onSkip, skipLabel = "Continuar sem confirmar o número" }: Props) {
  const contact = customer.use();
  const saved = pendingCode.use();
  const [now, setNow] = useState(() => Date.now());
  const [openedAt] = useState(now);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"enviar" | "confirmar" | "entrar" | null>(null);
  const [failure, setFailure] = useState<{ text: string; exit: boolean } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const working = useRef(false);

  /* Um código guardado há mais de 10 minutos ignora-se. Um que expire com o ecrã aberto fica: o servidor é que o recusa. */
  const sent = saved && saved.sentAt > openedAt - CODE_LIFE ? saved : null;
  const sentAt = sent?.sentAt;
  useEffect(() => {
    if (!sentAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sentAt]);
  const age = sentAt ? Math.max(0, Math.floor((now - sentAt) / 1000)) : 0;
  const wait = Math.max(0, RESEND - age);

  /* O código estava certo mas a página não chegou com a sessão, por exemplo com os cookies bloqueados. */
  useEffect(() => {
    if (busy !== "entrar") return;
    const timer = setTimeout(() => { working.current = false; setBusy(null); setFailure({ text: CONFIRM_FAILED, exit: true }); }, 8000);
    return () => clearTimeout(timer);
  }, [busy]);

  const focus = (selector: string) => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(selector)?.focus());

  const send = async (input: string) => {
    if (working.current) return;
    const phone = normalizePhone(input);
    if (!phone) {
      setFailure({ text: input ? errors.invalido : "Escreve o teu telemóvel.", exit: false });
      return void focus("input[type=tel]");
    }
    working.current = true;
    setBusy("enviar");
    setFailure(null);
    const result = await requestCode(phone).catch((): RequestResult => ({ ok: false, reason: "falha" }));
    working.current = false;
    setBusy(null);
    if (!result.ok) return setFailure({ text: errors[result.reason], exit: result.reason !== "invalido" });
    setCode("");
    startCode(result.challenge, phone);
    focus("input[autocomplete=one-time-code]");
  };

  const verify = async (value: string) => {
    if (working.current || !sent) return;
    if (value.length < 6) return setFailure({ text: "Escreve os 6 algarismos do código.", exit: false });
    working.current = true;
    setBusy("confirmar");
    setFailure(null);
    const result = await confirmCode(sent.challenge, value).catch((): ConfirmResult => ({ ok: false, reason: "falha" }));
    if (result.ok) {
      setBusy("entrar"); // até a página chegar com o cliente, que tira daqui estes campos
      return onEntered();
    }
    working.current = false;
    setBusy(null);
    setCode("");
    setFailure({ text: result.reason === "falha" ? CONFIRM_FAILED : errors[result.reason], exit: result.reason !== "errado" });
    focus("input[autocomplete=one-time-code]");
  };

  const change = () => {
    pendingCode.set(null);
    setFailure(null);
    setCode("");
    focus("input[type=tel]");
  };
  const skip = () => {
    pendingCode.set(null);
    onSkip();
  };
  const late = !!sent && age >= LATE;
  const message = failure?.text ?? problem;
  return (
    <div ref={root} className={styles.login}>
      {sent ? (
        <>
          <Text>Enviámos um código por WhatsApp para <b className={styles.nowrap}>{formatPhone(sent.phone)}</b></Text>
          <div onKeyDown={(e) => { if (isEnter(e)) verify(code); }}>
            <Field label="Código de 6 algarismos" error={!!message} hint={message}>
              <OneTimeCodeInput value={code} onChange={setCode} onComplete={verify} />
            </Field>
          </div>
          {whatsapp && <Text size="sm" tone="muted">Número só para mensagens automáticas. Fala connosco no {whatsapp}.</Text>}
          <div className={styles.actions}>
            <Button size="sm" disabled={wait > 0 || busy !== null} onClick={() => send(sent.phone)}>{busy === "enviar" ? "A enviar…" : wait ? `Enviar outro código (${wait} s)` : "Enviar outro código"}</Button>
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={change}>Mudar de número</Button>
          </div>
          {late && <Text size="sm">Não chegou? Confirma que este número tem WhatsApp.</Text>}
        </>
      ) : (
        <>
          <Field label="Telemóvel" error={!!message} hint={message}>
            <PhoneInput defaultCountry="PT" value={contact.phone} onKeyDown={(e) => { if (isEnter(e)) send(contact.phone); }}
              onChange={(phone) => { customer.set({ ...customer.get(), phone }); setFailure(null); }} />
          </Field>
          <Button variant="fill" color="primary" icon="messageCircle" aria-disabled={busy !== null} onClick={() => send(contact.phone)}>{busy === "enviar" ? "A enviar…" : "Receber código por WhatsApp"}</Button>
        </>
      )}
      {(late || failure?.exit) && <Button variant="outline" disabled={busy === "confirmar" || busy === "entrar"} onClick={skip}>{skipLabel}</Button>}
      <p className="visually-hidden" role="alert">{failure?.text}</p>
      {/* A contagem só se anuncia quando acaba. */}
      <p className="visually-hidden" role="status">{busy === "confirmar" || busy === "entrar" ? "A confirmar o código…" : sent && !busy && !wait ? "Já podes pedir outro código." : late ? `Não chegou? Podes escolher ${skipLabel}.` : ""}</p>
    </div>
  );
}
