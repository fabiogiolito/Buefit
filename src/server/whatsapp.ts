import "server-only";
import type { Settings } from "@/db/settings";

/* O único ficheiro que fala com a API do WhatsApp, da Meta. Só sabe enviar modelos e respostas: não conhece códigos nem pedidos. */

export type Sent = { ok: true; id: string } | { ok: false; error: string }; // error: só o código

const keys = () => ({ token: process.env.WHATSAPP_TOKEN, sender: process.env.WHATSAPP_PHONE_NUMBER_ID, version: process.env.WHATSAPP_API_VERSION });

/* Fora de produção nunca envia, mesmo com chaves. As condições com NODE_ENV ficam escritas por extenso
   para o Next retirar o ramo da consola do build de produção. */
export function whatsappMode(): "meta" | "consola" | "desligado" {
  if (process.env.NODE_ENV !== "production") return "consola";
  const { token, sender, version } = keys();
  return token && sender && version ? "meta" : "desligado";
}

/* A loja pede para confirmar o número antes de encomendar? Sem o envio ligado, é sempre pedido livre. */
export const asksCode = ({ mode }: Settings["login"]) => mode === "confirmar" && whatsappMode() !== "desligado";

/* ok quer dizer que a Meta aceitou a mensagem, não que ela chegou. Não repete: podia enviar duas. */
async function post(to: string, message: Record<string, unknown>): Promise<Sent> {
  if (whatsappMode() !== "meta") return { ok: false, error: "desligado" };
  const { token, sender, version } = keys();
  let error: string;
  try {
    const response = await fetch(`https://graph.facebook.com/${version}/${sender}/messages`, {
      method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", recipient_type: "individual",
        // Um id de utilizador ('PT.1349…') é de quem usa nome de utilizador e não mostra o número.
        ...(/^\+?\d+$/.test(to) ? { to: to.replace(/\D/g, "") } : { recipient: to }), ...message,
      }),
    });
    const body = await response.json().catch(() => null) as { messages?: { id?: string }[]; error?: { code?: number } } | null;
    if (response.ok) return { ok: true, id: body?.messages?.[0]?.id ?? "" };
    error = String(body?.error?.code ?? response.status);
  } catch (cause) {
    error = (cause as Error).name === "TimeoutError" ? "timeout" : "rede";
  }
  console.error("Falha a enviar pelo WhatsApp:", error); // nunca o corpo da resposta, que pode trazer o número
  return { ok: false, error };
}

/* `callbackData` volta tal e qual no webhook, com o estado da mensagem. */
export async function sendTemplate(to: string, name: string, components: unknown[], language = "pt_PT", callbackData?: string): Promise<Sent> {
  if (process.env.NODE_ENV !== "production") {
    const texts = (components as { parameters?: { text?: string }[] }[]).flatMap((c) => c.parameters ?? []).flatMap((p) => p.text ?? []);
    console.info(`[WhatsApp] ${name}: ${[...new Set(texts)].join(" · ")}`);
    return { ok: true, id: "consola" };
  }
  return post(to, { type: "template", template: { name, language: { code: language }, components }, biz_opaque_callback_data: callbackData });
}

/* Texto simples. A Meta só o aceita como resposta, até 24 horas depois da última mensagem da pessoa. */
export async function sendText(to: string, body: string): Promise<Sent> {
  if (process.env.NODE_ENV !== "production") {
    console.info(`[WhatsApp] resposta: ${body}`);
    return { ok: true, id: "consola" };
  }
  return post(to, { type: "text", text: { preview_url: false, body } });
}
