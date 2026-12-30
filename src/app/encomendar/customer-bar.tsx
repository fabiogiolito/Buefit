"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { Button, Modal, Text } from "uizg";
import { formatEuro } from "@/lib/format";
import type { Me } from "@/server/customer";
import { leave } from "./login-actions";
import { PhoneLogin } from "./phone-login";
import { customer, forgetDevice, owner, OWNER_KEY, pendingCode, zoneChoice } from "./store";
import styles from "./encomendar.module.css";

/* Põe os dados deste aparelho de acordo com a sessão. Quem nunca entrou não perde nada. */
function syncDevice(me: Me | null) {
  const current = owner.get();
  if (!me) {
    if (current) forgetDevice();
    return;
  }
  pendingCode.set(null);
  if (current === me.id) return;
  if (current) forgetDevice();
  const typed = customer.get();
  customer.set({ name: typed.name.trim() ? typed.name : me.name ?? "", phone: me.phone, address: typed.address.trim() ? typed.address : me.address });
  if (!zoneChoice.get() && me.zoneId) zoneChoice.set(String(me.zoneId));
  owner.set(me.id);
}

/* O topo da loja: quem está identificado, ou "Entrar". Monta-se uma só vez por página, em header.tsx. */
export function CustomerBar({ me, login, whatsapp }: { me: Me | null; login: boolean; whatsapp: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const greeting = useRef<HTMLParagraphElement>(null);
  const entered = useRef(false);

  const id = me?.id;
  // Só quando muda o cliente: os dados da ficha não se voltam a impor ao que a pessoa escreve.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => syncDevice(me), [id]);

  const enter = useRef<HTMLDivElement>(null);
  const before = useRef(id);
  useEffect(() => {
    const left = before.current && !id;
    before.current = id;
    // O botão com o foco desapareceu: "Sair" ao sair, e a janela ao entrar por ela.
    if (left && document.activeElement === document.body) enter.current?.querySelector("button")?.focus({ preventScroll: true });
    if (id && entered.current) {
      entered.current = false;
      greeting.current?.focus();
    }
  }, [id]);

  /* Entrar ou sair noutro separador, e voltar atrás para uma página que o browser guardou inteira. */
  useEffect(() => {
    const storage = (e: StorageEvent) => { if (e.key === OWNER_KEY) router.refresh(); };
    const shown = (e: PageTransitionEvent) => { if (e.persisted) router.refresh(); };
    window.addEventListener("storage", storage);
    window.addEventListener("pageshow", shown);
    return () => {
      window.removeEventListener("storage", storage);
      window.removeEventListener("pageshow", shown);
    };
  }, [router]);

  /* O Next guarda a página escondida ao navegar: a janela não pode ficar aberta. */
  useLayoutEffect(() => () => setOpen(false), []);

  if (me) {
    const first = me.name?.trim().split(/\s+/)[0];
    return (
      <div className={styles.customer}>
        <p ref={greeting} tabIndex={-1}><b>{first ? `Olá, ${first}` : "Olá"}</b>{me.balanceCents > 0 && <span>{formatEuro(me.balanceCents)} em créditos</span>}</p>
        <LeaveButton />
      </div>
    );
  }
  if (!login) return null;
  return (
    <div ref={enter} className={styles.customer}>
      <Button size="sm" variant="ghost" icon="user" onClick={() => setOpen(true)}>Entrar</Button>
      <Modal open={open} onClose={() => setOpen(false)} hideClose size="sm" title="Entrar" description="Confirma o teu número para preencheres os teus dados e veres os teus créditos."
        footer={<Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>}>
        {open && <PhoneLogin whatsapp={whatsapp} onEntered={() => { entered.current = true; }} onSkip={() => setOpen(false)} />}
      </Modal>
    </div>
  );
}

/* A página volta sem sessão, e é isso que limpa os dados do aparelho, em syncDevice(). */
export function LeaveButton() {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const out = () => pending || startTransition(async () => {
    setFailed(false);
    try { await leave(); } catch { setFailed(true); }
  });
  return (
    <>
      <Button size="sm" variant="ghost" aria-disabled={pending} onClick={out}>{pending ? "A sair…" : "Não és tu? Sair"}</Button>
      {failed && <Text size="sm" role="alert" className={styles.error}>Não foi possível sair. Tenta outra vez.</Text>}
    </>
  );
}
