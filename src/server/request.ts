import "server-only";
import { headers } from "next/headers";
import { ipGroup } from "@/lib/lockout";

/* Só para limites. Na Vercel este cabeçalho é escrito pela plataforma, o visitante não o consegue falsificar. */
export const clientIp = async () => ipGroup((await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "local");

/* Para o registo. Só o código: os erros do Drizzle trazem os parâmetros da consulta, ou seja, nome, telemóvel e morada. */
export function errorCode(error: unknown): string {
  const { name, code, cause } = error as { name?: string; code?: string; cause?: { code?: string } };
  return cause?.code ?? code ?? name ?? "desconhecido";
}
