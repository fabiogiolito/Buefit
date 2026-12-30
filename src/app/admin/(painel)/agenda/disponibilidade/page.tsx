import type { Metadata } from "next";
import { Banner } from "uizg";
import { db } from "@/db";
import { readPlan } from "@/db/agenda";
import { lisbonNow } from "@/lib/dates";
import { requireUser } from "@/server/auth";
import { AvailabilityEditor } from "./availability-editor";

export const metadata: Metadata = { title: "Disponibilidade" };

export default async function Page() {
  await requireUser();
  const now = new Date();
  const plan = await readPlan(db, lisbonNow(now).date);
  if (!plan) return <Banner color="danger" title="Faltam as regras de entrega" description="Corre npm run db:setup." />;
  return <AvailabilityEditor plan={plan} now={now.toISOString()} />;
}
