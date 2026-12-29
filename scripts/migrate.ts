/* Cria a base de dados se faltar e aplica as migrações de drizzle/. */
import { join } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Falta DATABASE_URL (ver .env.example).");

let client = new pg.Client({ connectionString: url });
try {
  await client.connect();
} catch (error) {
  if ((error as { code?: string }).code !== "3D000") throw error; // 3D000 = a base de dados não existe
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.slice(1));
  target.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: target.href });
  await admin.connect();
  await admin.query(`create database ${pg.escapeIdentifier(name)}`);
  await admin.end();
  console.log(`Base de dados ${name} criada.`);
  client = new pg.Client({ connectionString: url });
  await client.connect();
}
await migrate(drizzle(client), { migrationsFolder: join(import.meta.dirname, "../drizzle") });
await client.end();
console.log("Migrações aplicadas.");
