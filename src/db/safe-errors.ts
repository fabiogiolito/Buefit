/* Os erros do Drizzle trazem os parâmetros da consulta, e os do Postgres os valores da linha: nome, telemóvel e morada
   iam parar aos registos do servidor, também quando é o Next a escrevê-los. Aqui ficam só com a consulta, que não tem
   valores, e o código do erro, seja quem for que os apanhe. */
import { DrizzleQueryError } from "drizzle-orm";
import { PgPreparedQuery } from "drizzle-orm/pg-core";

type PgError = Error & { code?: string; constraint?: string; table?: string; column?: string };
type Run = (query: string, params: unknown[], work: () => Promise<unknown>) => Promise<unknown>;

export function safeError(error: unknown): unknown {
  if (!(error instanceof DrizzleQueryError)) return error;
  const { name, code, constraint, table, column } = (error.cause ?? {}) as PgError;
  const cause = Object.assign(new Error(`Erro do Postgres: ${code ?? name ?? "desconhecido"}`), { code, constraint, table, column });
  return new DrizzleQueryError(error.query, [], cause);
}

/* Todas as consultas passam por queryWithCache(), que é interno do Drizzle: se uma versão nova o mudar, safe-errors.test.ts falha. */
const prototype = PgPreparedQuery.prototype as unknown as { queryWithCache: Run & { safe?: true } };
const original = prototype.queryWithCache;
if (!original.safe) {
  prototype.queryWithCache = Object.assign(async function (this: unknown, ...args: Parameters<Run>) {
    try {
      return await original.apply(this, args);
    } catch (error) {
      throw safeError(error);
    }
  }, { safe: true as const });
}
