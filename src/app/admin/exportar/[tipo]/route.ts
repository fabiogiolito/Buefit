import { db } from "@/db";
import { exportKinds, exportName, type ExportKind } from "@/db/export";
import { lisbonNow } from "@/lib/dates";
import { parsePeriod } from "@/lib/period";
import { requireUser } from "@/server/auth";

/* Fora de (painel): o layout do admin não protege esta rota, só o requireUser(). */
export async function GET(request: Request, { params }: { params: Promise<{ tipo: string }> }) {
  await requireUser();
  const { tipo } = await params;
  if (!Object.hasOwn(exportKinds, tipo)) return new Response("Não existe.", { status: 404 });
  const kind = tipo as ExportKind;
  const query = new URL(request.url).searchParams;
  const period = parsePeriod(query.get("de"), query.get("ate"), lisbonNow().date);
  return new Response(await exportKinds[kind](db, period), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportName(kind, period)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
