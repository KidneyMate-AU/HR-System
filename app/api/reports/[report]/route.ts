import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { toCsv } from "@/lib/finance/csv";
import { isIsoDate, isReportKey, REPORTS } from "@/lib/finance/reports";
import { createServerSupabase } from "@/lib/supabase/server";

const HEADERS = { "Cache-Control": "no-store" };
const notFound = () => new NextResponse("Not found", { status: 404, headers: HEADERS });

/** Admin only (session at aal2 and inside the activity window, checked again by the SQL function). */
export async function GET(request: Request, { params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  const user = await requireApiUser();
  if (!user || user.role !== "admin" || !isReportKey(report)) return notFound();
  const q = new URL(request.url).searchParams;
  const from = q.get("from") ?? undefined;
  const to = q.get("to") ?? undefined;
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) return new NextResponse("Invalid range", { status: 400, headers: HEADERS });

  const def = REPORTS[report];
  const { data, error } = await (await createServerSupabase()).rpc(def.rpc, { p_from: from, p_to: to });
  if (error) {
    console.error("Could not run the report:", error.code);
    return new NextResponse("Unavailable", { status: 502, headers: HEADERS });
  }
  const rows = (data as unknown as Array<Record<string, string | null>>).map((r) => def.columns.map((c) => r[c]));
  return new NextResponse(toCsv([...def.columns], rows), {
    headers: { ...HEADERS, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${report}_${from}_${to}.csv"` },
  });
}
