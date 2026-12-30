import { db } from "@/db";
import { markReminder } from "@/db/agenda";
import { toId } from "@/db/orders";
import { getUser } from "@/server/auth";

/* Regista o toque em "Enviar lembrete". É um route handler, e não uma server action, para o browser poder
   acabar o envio (keepalive) quando o telemóvel já mudou para o WhatsApp. */
export async function POST(request: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Sessão terminada." }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  const id = toId((body as { id?: unknown } | null)?.id);
  if (!id) return Response.json({ error: "Pedido inválido." }, { status: 400 });
  return (await markReminder(db, id, user.id)) ? Response.json({ ok: true }) : Response.json({ error: "Este pedido já não espera por um lembrete." }, { status: 409 });
}
