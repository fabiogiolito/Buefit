import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import "./safe-errors.ts";
import * as schema from "./schema.ts";

/* Em desenvolvimento o módulo recarrega a cada alteração: guardar a ligação evita esgotar o Postgres. */
const store = globalThis as { __pool?: Pool };

function pool() {
  if (!process.env.DATABASE_URL) throw new Error("Falta DATABASE_URL (ver .env.example).");
  return new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
}

export const db = drizzle(store.__pool ??= pool(), { schema, casing: "snake_case" });

export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
