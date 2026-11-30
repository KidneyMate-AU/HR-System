import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { evaluateWorkday } from "@/lib/attendance/evaluate";
import { createAdminSupabase } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const BATCH = 200;

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

async function run(req: NextRequest) {
  if (!authorised(req)) return new NextResponse("Unauthorized", { status: 401 });
  const db = createAdminSupabase();
  const { data, error } = await db
    .from("attendance_days")
    .select("employee_id, work_date")
    .eq("needs_evaluation", true)
    .order("work_date")
    .limit(BATCH);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  let evaluated = 0;
  let failed = 0;
  for (const d of data) {
    try {
      await evaluateWorkday(db, d.employee_id, d.work_date);
      evaluated++;
    } catch {
      failed++;
    }
  }
  return NextResponse.json({ evaluated, failed });
}

export const GET = run;
export const POST = run;
