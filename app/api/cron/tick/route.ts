import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { drainDriveJobs } from "@/lib/drive/sync";
import { drainOutbox } from "@/lib/outbox/drain";

export const dynamic = "force-dynamic";

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

// Phase 3's attendance evaluation joins when it merges.
async function tick(req: NextRequest) {
  if (!authorised(req)) return new NextResponse("Unauthorized", { status: 401 });
  let outbox: unknown = { error: true };
  let drive: unknown = { error: true };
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
  return NextResponse.json({ outbox, drive });
}

export const GET = tick;
export const POST = tick;
