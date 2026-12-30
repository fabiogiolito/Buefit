"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { Button, Text } from "uizg";
import { formatEuro } from "@/lib/format";
import type { Me } from "@/server/customer";
import { leave } from "./login-actions";
import { customer, forgetDevice, owner, OWNER_KEY, pendingCode, rememberPlace, zoneChoice } from "./store";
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
export function CustomerBar({ me }: { me: Me | null }) {
  const router = useRouter();
  const path = usePathname();

  const id = me?.id;
  // Só quando muda o cliente: os dados da ficha não se voltam a impor ao que a pessoa escreve.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => syncDevice(me), [id]);

  const enter = useRef<HTMLDivElement>(null);
  const before = useRef(id);
  useEffect(() => {
    const left = before.current && !id;
    before.current = id;
    // O botão "Sair", que tinha o foco, desapareceu.
    if (left && document.activeElement === document.body) enter.current?.querySelector("a")?.focus({ preventScroll: true });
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

  if (me) {
    const percent = me.discountPercent;
    const name = (percent > 0 && me.companyName) || me.name?.trim().split(/\s+/)[0];
    return (
      <div className={styles.customer}>
        <p><b>{name ? `Olá, ${name}` : "Olá"}{percent > 0 && !name?.endsWith(".") && "."}</b>{percent > 0 && <span>Tens {percent}% de desconto.</span>}{me.balanceCents > 0 && <span>{formatEuro(me.balanceCents)} em créditos</span>}</p>
        <LeaveButton />
      </div>
    );
  }
  if (path === "/login") return null;
  return <div ref={enter} className={styles.customer}><Button size="sm" variant="ghost" icon="user" href="/login" onClick={rememberPlace}>Entrar</Button></div>;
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
