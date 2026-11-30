import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { drainOutbox } from "@/lib/outbox/drain";

export const dynamic = "force-dynamic";

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

// Phase 4 Task 3 adds Drive jobs here; Phase 3's attendance evaluation joins when it merges.
async function tick(req: NextRequest) {
  if (!authorised(req)) return new NextResponse("Unauthorized", { status: 401 });
  return NextResponse.json({ outbox: await drainOutbox() });
}

export const GET = tick;
export const POST = tick;
