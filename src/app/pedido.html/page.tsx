import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, Banner, Card } from "uizg";
import { decodeOrderCode, orderTotals, semanaRepetida } from "@/lib/legacy-orders";
import styles from "./order.module.css";

/* Links já enviados por WhatsApp, do site antigo: /pedido.html?c=BF-…
   Não usa a base de dados, e os textos ficam aqui de propósito: é uma fotografia congelada. */

const title = "Bué FIT! — O teu pedido";
const description = "Resumo da tua encomenda de marmitas saudáveis.";
const image = { url: "/images/og.jpg", width: 1200, height: 630 };
export const metadata: Metadata = {
  title, description,
  robots: { index: false },
  openGraph: { type: "website", locale: "pt_PT", title, description, images: [image] },
  twitter: { card: "summary_large_image", title, description, images: [image.url] },
};

type Props = { searchParams: Promise<{ c?: string | string[] }> };

export default function Page({ searchParams }: Props) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand}><Image src="/images/wordmark_h.svg" alt="Bué FIT!" width={119} height={44} loading="eager" /></Link>
        <h1>O teu pedido</h1>
        <p>Resumo da encomenda</p>
      </header>
      <main>
        <Suspense fallback={<Card>A abrir o pedido…</Card>}><Order searchParams={searchParams} /></Suspense>
      </main>
    </div>
  );
}

/* Igual ao site antigo: não usar formatEuro, que arredonda de outra forma. */
const eur = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;

async function Order({ searchParams }: Props) {
  const { c } = await searchParams;
  const code = Array.isArray(c) ? c[0] : c;
  if (!code) return <Card>Não encontrámos nenhum pedido neste link.</Card>;

  const { items, zone, weekKey, checksumOk, errors } = decodeOrderCode(code);
  if (!items.length || errors.length || !checksumOk)
    return <Banner color="danger" title="Não foi possível ler este pedido — confirma que o link foi copiado por completo." />;

  const totals = orderTotals(items);
  const count = items.reduce((sum, item) => sum + item.qty, 0);
  const menuChanged = semanaRepetida(weekKey) && items.some((item) => ["semanal", "sopa", "sumo"].includes(item.kind));

  return (
    <>
      <Card size="lg">
        <h2 className={styles.count}>{count} {count === 1 ? "item" : "itens"}</h2>
        <ul className={styles.items}>
          {items.map((item, i) => (
            <li key={i}>
              <span className={styles.qty}>{item.qty}×</span>
              <div>
                <p className={styles.name}><Badge variant="flat" color="primary">{item.tag}</Badge> {item.title}</p>
                {item.desc && <p className={styles.desc}>{item.desc}</p>}
              </div>
              <p className={styles.price}>
                {eur(item.price * item.qty)}
                {item.extra > 0 && <small>inclui {eur(item.extra * item.qty)} extras</small>}
              </p>
            </li>
          ))}
        </ul>
        <dl className={styles.totals}>
          <div><dt>Subtotal</dt><dd>{eur(totals.subtotal)}</dd></div>
          {totals.packs.map((pack) => (
            <div key={pack.label} className={styles.saving}><dt>Pacote {pack.label} ({pack.packs.join("+")})</dt><dd>−{eur(pack.saving)}</dd></div>
          ))}
          <div><dt>Entrega{zone && ` (${zone[0]})`}</dt><dd>{zone ? eur(zone[1]) : "zona por definir"}</dd></div>
          <div className={styles.total}><dt>Total</dt><dd>{eur(totals.total + (zone?.[1] ?? 0))}</dd></div>
        </dl>
      </Card>
      {menuChanged && (
        <p className={styles.note}>O menu desta semana foi atualizado e os pratos podem não corresponder ao que escolheste. A equipa confirma contigo pelo WhatsApp.</p>
      )}
    </>
  );
}
