import "server-only";
import { db } from "@/db";
import { readPlan } from "@/db/agenda";

/* Regras de entrega e dias especiais, também os passados: um menu em curso pode ter começado antes de hoje. */
export async function menuPlan() {
  const plan = await readPlan(db, "2000-01-01");
  if (!plan) throw new Error("Faltam as regras de entrega: corre npm run db:setup.");
  return plan;
}
