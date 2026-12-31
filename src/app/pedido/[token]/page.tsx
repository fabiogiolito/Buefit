import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Banner, Button, CopyButton, Text } from "uizg";
import { ShopHeader } from "@/app/encomendar/header";
import { LinePrice, Totals } from "@/app/encomendar/totals";
import styles from "@/app/encomendar/encomendar.module.css";
import { isConfirmed } from "@/lib/credits";
import { formatDate } from "@/lib/dates";
import { fillTemplate, formatEuro, orderNumber, whatsappUrl } from "@/lib/format";
import { siteUrl } from "@/lib/site-url";
import { getUser } from "@/server/auth";
import { getPublicOrder, orderIdByToken, type PublicOrder } from "@/server/orders";
import { getSettings } from "@/server/settings";
import { SendOrder } from "./send-order";

export async function generateMetadata(): Promise<Metadata> {
  const { seo } = await getSettings();
  return { title: seo.orderTitle, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

const STATUS: Record<Exclude<PublicOrder["status"], "cancelado">, string> = {
  criado: "À espera de confirmação", confirmado: "Confirmado", em_preparacao: "Em preparação", entregue: "Entregue",
};

/* Como o cliente escolheu pagar. null nos pedidos sem método, por exemplo os antigos. */
const paymentText = (order: PublicOrder) => [order.useCredits && "Créditos Bué FIT!", order.methodName].filter(Boolean).join(" + ") || null;

/* Só o que esta página já mostra: quem tiver o link vê a mensagem. */
function orderMessage(order: PublicOrder, template: string, token: string) {
  const day = formatDate(order.deliveryDate);
  return fillTemplate(template, {
    numero: orderNumber(order.reference), nome: order.firstName, dia: day, data: day, zona: order.zoneName, pagamento: paymentText(order) ?? "por combinar", total: formatEuro(order.totalCents - order.creditCents),
    link: `${siteUrl}/pedido/${token}`,
    itens: order.items.map((i) => `- ${i.quantity}x ${i.name}${i.sizeName ? ` (${i.sizeName})` : ""}${i.description ? `: ${i.description}` : ""}`).join("\n"),
  });
}

async function Order({ params, searchParams }: PageProps<"/pedido/[token]">) {
  const { token } = await params;
  const isNew = (await searchParams).novo === "1";
  const order = await getPublicOrder(token);
  if (!order) notFound();
  const { contacts, messages } = await getSettings();
  const number = orderNumber(order.reference);
  const contact = contacts.whatsapp && (
    <div className={styles.actions}>
      <Button href={whatsappUrl(contacts.whatsapp)} {...{ target: "_blank", rel: "noreferrer" }}>Falar no WhatsApp</Button>
      <CopyButton variant="ghost" value={contacts.whatsapp} copiedLabel="Número copiado" aria-label={`Copiar o número ${contacts.whatsapp}`}>{contacts.whatsapp}</CopyButton>
    </div>
  );

  if (order.status === "cancelado") {
    return (
      <>
        <h1>Pedido {number}</h1>
        <Banner title="Este pedido foi cancelado" description="Se foi engano ou tiveres alguma dúvida, fala connosco." />
        {contact}
      </>
    );
  }
  return (
    <>
      {isNew && order.status === "criado" ? <SendOrder number={number} token={token} message={orderMessage(order, messages.order, token)} whatsapp={contacts.whatsapp} /> : <h1>Pedido {number}</h1>}
      <section className={styles.box}>
        <dl className={styles.facts}>
          <dt>Estado</dt><dd><Badge variant="flat" color="primary">{order.dispatchedAt && isConfirmed(order.status) && order.status !== "entregue" ? "A caminho" : STATUS[order.status]}</Badge></dd>
          {order.firstName && <><dt>Nome</dt><dd>{order.firstName}</dd></>}
          <dt>Entrega</dt><dd>{formatDate(order.deliveryDate)}{!isConfirmed(order.status) && <Text size="sm" tone="muted">O dia ainda vai ser confirmado por nós.</Text>}</dd>
          <dt>Zona</dt><dd>{order.zoneName}</dd>
          {paymentText(order) && <><dt>Pagamento</dt><dd>{paymentText(order)}</dd></>}
        </dl>
      </section>
      <section className={styles.box}>
        <h2>Itens</h2>
        <ul className={styles.lines}>
          {order.items.map((item, i) => (
            <li key={i}>
              <div className={styles.lineTop}>
                <p>{item.quantity} × <span className={styles.tag}>{item.sizeName ?? item.categoryName}</span><b>{item.name}</b></p>
                <LinePrice line={item} />
              </div>
              {item.components.length > 0
                ? <p className={styles.lineText}>{item.components.map((c, i, all) => (c.role === all[i - 1]?.role ? `, ${c.name}` : `${i ? " · " : ""}${c.role}: ${c.name}`)).join("")}</p>
                : item.description && <p className={styles.lineText}>{item.description}</p>}
            </li>
          ))}
        </ul>
        <Totals {...order} feeCents={order.deliveryFeeCents} zoneName={order.zoneName} />
        {order.useCredits && !isConfirmed(order.status) && <Text>Pediste para usar os teus créditos. Confirmamos por WhatsApp.</Text>}
      </section>
      <Text tone="muted">Para alterar ou cancelar, fala connosco.</Text>
      {contact}
    </>
  );
}

/* Só para quem tem sessão da equipa. Tem o seu Suspense: a página do cliente não espera por isto, e sem o cookie da equipa nem há consulta. */
async function AdminLink({ params }: Pick<PageProps<"/pedido/[token]">, "params">) {
  if (!(await getUser())) return null;
  const id = await orderIdByToken((await params).token);
  return id && <div><Button icon="arrowUpRight" href={`/admin/pedidos/${id}`}>Abrir no admin</Button></div>;
}

export default function Page(props: PageProps<"/pedido/[token]">) {
  return (
    <>
      <ShopHeader />
      <main className={styles.order}>
        <Suspense fallback={null}><AdminLink params={props.params} /></Suspense>
        <Suspense fallback={<div className={styles.skeleton} role="status" aria-label="A carregar" />}><Order {...props} /></Suspense>
      </main>
    </>
  );
}
