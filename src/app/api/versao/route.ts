import { connection } from "next/server";

/* A versão que está publicada agora. O Skew Protection da Vercel só prende à versão antiga os pedidos que o Next faz sozinho;
   um fetch() normal, como o de new-version.tsx, vai sempre à mais recente. Vazio fora da Vercel. */
export async function GET() {
  await connection();
  return new Response(process.env.VERCEL_DEPLOYMENT_ID ?? "", { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
}
