import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runAttendanceSweep } from "@/lib/attendance/sweep";
import { drainDriveJobs } from "@/lib/drive/sync";
import { runInvoiceSweep } from "@/lib/finance/invoice-service";
import { retrySignedCopiesWith } from "@/lib/offers/service";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { drainOutbox } from "@/lib/outbox/drain";

export const dynamic = "force-dynamic";

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

async function tick(req: NextRequest) {
  if (!authorised(req)) return new NextResponse("Unauthorized", { status: 401 });
  let outbox: unknown = { error: true };
  let drive: unknown = { error: true };
  let attendance: unknown = { error: true };
  let invoices: unknown = { error: true };
  try {
    outbox = await drainOutbox();
  } catch (e) {
    console.error("Outbox drain failed:", (e as Error).message);
  }
  try {
    drive = await drainDriveJobs(10);
  } catch (e) {
    console.error("Drive drain failed:", (e as Error).message);
  }
  try {
    attendance = await runAttendanceSweep();
  } catch (e) {
    console.error("Attendance sweep failed:", (e as Error).message);
  }
  try {
    // Idempotent, so running it on every tick is the same as once a day.
    const { error } = await createAdminSupabase().rpc("expire_compliance_items");
    if (error) throw new Error(error.code ?? "error");
  } catch (e) {
    console.error("Compliance expiry sweep failed:", (e as Error).message);
  }
  try {
    invoices = await runInvoiceSweep(createAdminSupabase());
  } catch (e) {
    console.error("Invoice sweep failed:", (e as Error).message);
  }
  let signedCopies: unknown = { error: true };
  try {
    signedCopies = { made: await retrySignedCopiesWith(createAdminSupabase(), 5) };
  } catch (e) {
    console.error("Signed copy retry failed:", (e as Error).message);
  }
  return NextResponse.json({ outbox, drive, attendance, invoices, signedCopies });
}

export const GET = tick;
export const POST = tick;
