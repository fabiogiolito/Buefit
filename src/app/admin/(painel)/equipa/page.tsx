import type { Metadata } from "next";
import { asc, desc } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireUser } from "@/server/auth";
import { Team } from "./team";

export const metadata: Metadata = { title: "Equipa" };

export default async function Page() {
  const me = await requireUser();
  const list = await db.select({ id: users.id, name: users.name, email: users.email, active: users.active }).from(users).orderBy(desc(users.active), asc(users.name));
  return <Team users={list} myId={me.id} />;
}
