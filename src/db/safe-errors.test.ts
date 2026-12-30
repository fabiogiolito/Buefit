import assert from "node:assert/strict";
import test, { after } from "node:test";
import { inspect } from "node:util";
import { sql } from "drizzle-orm";
import { db } from "./index.ts";
import { isLocalDatabase } from "./local.ts";
import { customers } from "./schema.ts";

after(() => db.$client.end());

test("os erros da base de dados não levam nome, telemóvel nem morada", { skip: !isLocalDatabase() && "só com o Postgres local" }, async () => {
  const secrets = ["Maria Segredo", "912345678", "Rua Escondida"];
  const attempts = [
    () => db.insert(customers).values({ name: secrets[0], phone: secrets[1], lastAddress: secrets[2] }), // telemóvel sem indicativo: 23514
    () => db.transaction((tx) => tx.insert(customers).values({ name: secrets[0], phone: secrets[1], lastAddress: secrets[2] }).returning()),
    () => db.execute(sql`select ${secrets[0]}::int`), // o valor vem na mensagem do Postgres: 22P02
  ];
  for (const [i, work] of attempts.entries()) {
    await assert.rejects(work, (error: Error & { cause: { code: string } }) => {
      const written = `${inspect(error, { depth: 9, showHidden: true })}\n${error.stack}\n${JSON.stringify(error)}`;
      for (const secret of secrets) assert.ok(!written.includes(secret), secret);
      assert.equal(error.cause.code, i < 2 ? "23514" : "22P02"); // attempt() e errorCode() continuam a saber o que foi
      return true;
    });
  }
});
