import { Suspense } from "react";
import { requireUser } from "@/server/auth";
import { AdminShell } from "./admin-shell";

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return <Suspense><Shell>{children}</Shell></Suspense>;
}

async function Shell({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return <AdminShell user={user} version={process.env.VERCEL_DEPLOYMENT_ID ?? ""}>{children}</AdminShell>;
}
