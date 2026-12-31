import { NextResponse, type NextRequest } from "next/server";
import { isOrderToken } from "@/db/codes";
import { isDate } from "@/lib/dates";
import { orderIdByToken } from "@/server/orders";

export const config = { matcher: ["/pedido/:token", "/admin/agenda/:dia"] };

/* A página responde 200 antes de consultar a base de dados (Cache Components), por isso o 404 de um
   link errado tem de ser decidido aqui. O conteúdo vem de app/not-found.tsx. */
export async function proxy(request: NextRequest) {
  const [, area, token, day = ""] = request.nextUrl.pathname.split("/");
  // O mesmo para a data das entregas do dia: a página mostra o not-found.tsx, daqui vai o estado.
  if (area === "admin") return ["disponibilidade", "lembrete"].includes(day) || isDate(day) && day.startsWith("20") ? NextResponse.next() : NextResponse.rewrite(request.url, { status: 404 });
  if (isOrderToken(token) && (await orderIdByToken(token))) return NextResponse.next();
  return NextResponse.rewrite(new URL("/pedido/x/x", request.url), { status: 404 }); // não existe: o next start ignora o estado e só dá 404 assim
}
