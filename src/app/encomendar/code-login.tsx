"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Field, Input } from "uizg";
import { whatsappUrl } from "@/lib/format";
import { waitText } from "@/lib/lockout";
import { enterWithCode, type EnterResult } from "./login-actions";
import { isEnter } from "./phone-login";
import { inSeconds } from "./store";
import styles from "./encomendar.module.css";

const FAILED = "Não conseguimos confirmar o código. Tenta outra vez.";
const texts = {
  errado: "Este código não está certo. Fala connosco pelo WhatsApp e ajudamos-te.",
  bloqueado: "Houve várias tentativas erradas. Se o teu código não funciona, fala connosco pelo WhatsApp.",
};

type Props = {
  whatsapp: string;
  optional?: boolean; // ao finalizar, onde é um campo entre outros
  initial?: string; // o código que veio no link: usa-se logo
  onEntered: () => void; // código certo: a página já vem a caminho com o cliente
};

/* O código que a equipa enviou ao cliente, em /login e ao finalizar. Não tem <form>: vive dentro do de finalizar. */
export function CodeLogin({ whatsapp, optional, initial = "", onEntered }: Props) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ text: string; contact: boolean; until: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const root = useRef<HTMLDivElement>(null);
  const working = useRef(false);

  const until = failure?.until ?? 0;
  const wait = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);

  const show = (text: string, contact = false, seconds = 0) => {
    working.current = false;
    setBusy(false);
    setNow(inSeconds(0));
    setFailure({ text, contact, until: seconds && inSeconds(seconds) });
    requestAnimationFrame(() => root.current?.querySelector("input")?.focus());
  };
  const enter = async (value: string) => {
    if (working.current || wait) return;
    if (!value.trim()) return show("Escreve o teu código de cliente.");
    working.current = true;
    setBusy(true);
    setFailure(null);
    const result = await enterWithCode(value).catch((): EnterResult => ({ ok: false, reason: "falha" }));
    if (!result.ok) return result.reason === "falha" ? show(FAILED) : show(texts[result.reason], true, result.waitSeconds);
    onEntered();
    // A página não chegou com a sessão, por exemplo com os cookies bloqueados. Se chegou, isto já não está no ecrã.
    setTimeout(() => { if (root.current) show(FAILED); }, 8000);
  };

  const first = useRef(enter);
  useEffect(() => { if (initial) first.current(initial); }, [initial]);

  const message = failure && `${failure.text}${until ? wait ? ` Podes tentar outra vez daqui a ${waitText(wait)}.` : " Já podes tentar outra vez." : ""}`;
  return (
    <div ref={root} className={styles.login}>
      <div className={styles.codeField} onKeyDown={(e) => { if (isEnter(e)) enter(code); }}>
        <Field label={optional ? "Código de cliente (opcional)" : "Código de cliente"} error={!!message} hint={message ?? (optional ? "Preenchemos o resto por ti." : "Está na mensagem que te enviámos. Também podes colar o link inteiro.")}>
          <Input autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={2000} value={code} onChange={(e) => { setCode(e.target.value); if (!wait) setFailure(null); }} />
        </Field>
      </div>
      <div className={styles.actions}>
        <Button aria-disabled={busy || wait > 0} onClick={() => enter(code)}>{busy ? "A confirmar…" : "Usar código"}</Button>
        {failure?.contact && whatsapp && <Button variant="outline" icon="messageCircle" href={whatsappUrl(whatsapp)} {...{ target: "_blank", rel: "noreferrer" }}>Falar no WhatsApp</Button>}
      </div>
      {/* A contagem só se anuncia ao começar e ao acabar. */}
      <p className="visually-hidden" role="status">{busy ? "A confirmar o código…" : until && !wait ? "Já podes tentar outra vez." : ""}</p>
    </div>
  );
}
