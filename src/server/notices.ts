import "server-only";
import { after, connection } from "next/server";
import { db } from "@/db";
import { claimNotice, finishNotice, NOTICE_DELAY_MS, type ClaimedNotice, type SendResult } from "@/db/notices";
import { noticeTemplates } from "@/lib/notices";
import { errorCode } from "./request";
import { sendTemplate, whatsappMode } from "./whatsapp";

/* Sem envio ligado os avisos ficam simulados, e um simulado é definitivo: ligar as chaves depois não o envia. */
export const noticesLive = () => whatsappMode() === "meta";

async function sendNotice({ id, attempt, kind, phone, params, token }: ClaimedNotice): Promise<SendResult> {
  if (!noticesLive()) return "simulado";
  const text = (value: string) => ({ type: "text", text: value });
  const sent = await sendTemplate(phone, noticeTemplates[kind].name, [
    { type: "body", parameters: params.map(text) }, { type: "button", sub_type: "url", index: "0", parameters: [text(token)] },
  ], undefined, `aviso:${id}:${attempt}`);
  return sent.ok ? "enviado" : { error: sent.error };
}

const BATCH = 5;

/* Envia tudo o que já esperou o suficiente. Nunca lança: o trabalho da equipa não depende disto. */
export async function sendDueNotices(send: typeof sendNotice = sendNotice, now = () => new Date()) {
  try {
    for (let more = true; more;) {
      const batch: ClaimedNotice[] = [];
      while (more && batch.length < BATCH) {
        const notice = await claimNotice(db, now());
        if (!notice) more = false;
        else if (notice !== "tratado") batch.push(notice);
      }
      await Promise.all(batch.map(async (notice) => {
        try {
          await finishNotice(db, notice.id, notice.attempt, await send(notice), now());
        } catch (error) {
          console.error("Falha no aviso", notice.id, errorCode(error)); // fica como falhado, sem resposta
        }
      }));
    }
  } catch (error) {
    console.error("Falha a tratar dos avisos:", errorCode(error));
  }
}

/* Depois de responder à equipa, espera o tempo de anular e envia. Se o servidor parar entretanto, o aviso fica na fila e
   sai quando alguém abrir os pedidos ou a agenda, ou no próximo webhook. */
export const scheduleNotices = () => after(async () => {
  await new Promise((resolve) => setTimeout(resolve, NOTICE_DELAY_MS + 500));
  await sendDueNotices();
});

/* Para as páginas: envia, depois de responder, o que ficou para trás. O `connection()` deixa de fora as pré-leituras de
   uma ligação, onde o Next recusa qualquer `fetch()` e o aviso ficaria como falhado. */
export async function sendOverdueNotices() {
  await connection();
  after(() => sendDueNotices());
}
