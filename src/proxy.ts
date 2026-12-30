import { NextResponse, type NextRequest } from "next/server";
import { orderExists } from "@/server/orders";

export const config = { matcher: "/pedido/:token" };

/* A página responde 200 antes de consultar a base de dados (Cache Components), por isso o 404 de um
   link errado tem de ser decidido aqui. O conteúdo vem de pedido/[token]/not-found.tsx. */
export async function proxy(request: NextRequest) {
  const token = request.nextUrl.pathname.split("/")[2];
  if (/^[\w-]{22}$/.test(token) && (await orderExists(token))) return NextResponse.next();
  return NextResponse.rewrite(new URL("/pedido/x", request.url), { status: 404 });
}
