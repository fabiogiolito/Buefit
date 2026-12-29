/* npm run user:create -- email@exemplo.pt "Nome"
   Cria um utilizador do admin. Se o email já existir, muda a palavra-passe e fecha as sessões abertas. */
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { eq } from "drizzle-orm";
import { db } from "../src/db/index.ts";
import { sessions, users } from "../src/db/schema.ts";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/lib/password.ts";

const [email = "", name = ""] = process.argv.slice(2).map((s) => s.trim());
if (!/^\S+@\S+\.\S+$/.test(email) || !name) {
  console.error('Uso: npm run user:create -- email@exemplo.pt "Nome"');
  process.exit(1);
}

/* A palavra-passe pede-se aqui, e não como argumento, para não ficar no histórico do terminal. */
process.stdout.write(`Palavra-passe (mínimo ${MIN_PASSWORD_LENGTH} caracteres, não aparece no ecrã): `);
const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
const prompt = createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY });
const password = await prompt.question("");
prompt.close();
console.log();
if (password.length < MIN_PASSWORD_LENGTH) {
  console.error("Palavra-passe demasiado curta.");
  process.exit(1);
}

const passwordHash = await hashPassword(password);
const [user] = await db.insert(users).values({ email: email.toLowerCase(), name, passwordHash })
  .onConflictDoUpdate({ target: users.email, set: { name, passwordHash, active: true } }).returning();
await db.delete(sessions).where(eq(sessions.userId, user.id));
console.log(`Utilizador ${user.email} pronto.`);
await db.$client.end();
