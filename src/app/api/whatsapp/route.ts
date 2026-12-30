import { after } from "next/server";
import { sendDueNotices } from "@/server/notices";
import { handleWebhook, sendReplies, validSignature } from "@/server/whatsapp-webhook";

/* O webhook da Meta: o estado dos avisos e as respostas dos clientes. É público; quem o protege é a assinatura. */

const MAX_BYTES = 3 * 1024 * 1024;
const answer = (status: number) => new Response(null, { status });

/* A Meta confirma o endereço uma vez, ao configurar. */
export async function GET(request: Request) {
  const { searchParams: params } = new URL(request.url);
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!token || params.get("hub.mode") !== "subscribe" || params.get("hub.verify_token") !== token) return answer(403);
  return new Response(params.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
}

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return answer(503);
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return answer(413);
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length > MAX_BYTES) return answer(413);
  if (!validSignature(body, request.headers.get("x-hub-signature-256"), secret)) return answer(401);

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return answer(400);
  }
  const { ok, replies } = await handleWebhook(payload);
  after(async () => {
    await sendReplies(replies);
    await sendDueNotices();
  });
  return answer(ok ? 200 : 500); // com 500 a Meta repete durante 7 dias
}
