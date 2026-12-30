/* Contas da equipa. A sessão verifica-se em quem chama. */
import { asc, eq } from "drizzle-orm";
import type { Db } from "./index.ts";
import { sessions, users } from "./schema.ts";

/* Desativar termina logo as sessões. O último utilizador ativo não se desativa: as linhas dos ativos
   ficam bloqueadas antes de contar, para duas desativações ao mesmo tempo não deixarem zero. */
export async function setUserActive(db: Db, id: number, active: boolean): Promise<"ok" | "ultimo"> {
  return db.transaction(async (tx) => {
    const activeUsers = await tx.select({ id: users.id }).from(users).where(eq(users.active, true)).orderBy(asc(users.id)).for("update");
    if (!active && !activeUsers.some((u) => u.id !== id)) return "ultimo";
    await tx.update(users).set({ active }).where(eq(users.id, id));
    await tx.delete(sessions).where(eq(sessions.userId, id));
    return "ok";
  });
}
