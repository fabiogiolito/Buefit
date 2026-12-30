import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/db";
import { readSettings } from "@/db/catalog";
import { applyStatus, recordMessage } from "@/db/notices";
import { replyCommand, replyText } from "@/lib/notices";
import { normalizePhone } from "@/lib/phone";
import { errorCode } from "./request";
import { sendText } from "./whatsapp";

/* O que a Meta envia para /api/whatsapp. Só se chama depois de validSignature(). */

export function validSignature(body: Uint8Array, header: string | null, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(body).digest();
  const received = Buffer.from(/^sha256=([0-9a-f]{64})$/i.exec(header ?? "")?.[1] ?? "", "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

type Status = { status?: string; timestamp?: string; biz_opaque_callback_data?: string; errors?: { code?: number }[] };
type Message = { from?: string; from_user_id?: string; timestamp?: string; type?: string; text?: { body?: string }; button?: { text?: string } };
type Value = { metadata?: { display_phone_number?: string; phone_number_id?: string }; statuses?: Status[]; messages?: Message[] };
type Payload = { entry?: { changes?: { value?: Value }[] }[] };

const list = <T>(value: T[] | undefined): T[] => (Array.isArray(value) ? value.filter((v) => v && typeof v === "object") : []);
const instant = (seconds: string | undefined) => (/^\d{9,11}$/.test(String(seconds)) ? new Date(Number(seconds) * 1000) : null);
const digits = (text: string) => text.replace(/\D/g, "");
/* Não são mensagens para a equipa: uma reação, ou a pessoa a mudar de número. */
const SILENT = ["reaction", "system"];

export type AutoReply = { to: string; text: string };

/* Trata tudo o que conseguir. `ok: false` se a base de dados falhou em alguma: a Meta volta a enviar o conjunto, e repetir não faz mal. */
export async function handleWebhook(payload: unknown, now = new Date()): Promise<{ ok: boolean; replies: AutoReply[] }> {
  const replies: AutoReply[] = [];
  let ok = true;
  const attempt = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      ok = false;
      console.error("Falha a tratar uma notificação do WhatsApp:", errorCode(error));
    }
  };
  const values = list((payload as Payload | null)?.entry).flatMap((e) => list(e.changes)).flatMap((c) => c.value ?? [])
    .filter((v) => v.metadata?.phone_number_id && v.metadata.phone_number_id === process.env.WHATSAPP_PHONE_NUMBER_ID);
  let teamPhone: string | null = null;
  if (values.some((v) => list(v.messages).length)) await attempt(async () => { teamPhone = normalizePhone((await readSettings(db)).contacts.whatsapp); });
  if (!ok) return { ok, replies };

  for (const value of values) {
    for (const status of list(value.statuses)) {
      const [, id, tries] = /^aviso:(\d{1,9}):(\d{1,6})$/.exec(String(status.biz_opaque_callback_data)) ?? []; // sem isto não é um aviso nosso
      const code = status.errors?.[0]?.code;
      if (id) await attempt(() => applyStatus(db, Number(id), Number(tries), String(status.status), instant(status.timestamp) ?? now, Number.isInteger(code) ? String(code) : null));
    }
    const shared = !!teamPhone && digits(String(value.metadata?.display_phone_number)) === digits(teamPhone);
    for (const message of list(value.messages)) {
      const at = instant(message.timestamp);
      const to = /^\d{8,15}$/.test(String(message.from)) ? `+${message.from}` : /^[A-Z]{2}\.[\w.]{1,140}$/.test(String(message.from_user_id)) ? message.from_user_id! : null;
      if (!at || !to || SILENT.includes(String(message.type))) continue;
      const written = message.type === "text" ? message.text?.body : message.type === "button" ? message.button?.text : undefined;
      await attempt(async () => {
        const reply = await db.transaction((tx) => recordMessage(tx, { address: to, command: typeof written === "string" ? replyCommand(written) : null, at, shared }, now));
        if (reply && (teamPhone || reply !== "outra")) replies.push({ to, text: replyText(reply, teamPhone ?? "") });
      });
    }
  }
  return { ok, replies };
}

export async function sendReplies(replies: AutoReply[]) {
  for (const { to, text } of replies) await sendText(to, text); // sendText() não lança e só regista o código do erro
}
