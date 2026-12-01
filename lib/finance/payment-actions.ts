"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { acknowledgePaymentWith, recordPaymentWith, verifyPaymentWith } from "./payment-service";
import type { RecordPaymentInput } from "./payments";

export async function recordPayment(input: RecordPaymentInput): Promise<ActionResult> {
  await requireAdmin();
  const res = await recordPaymentWith({ user: await createServerSupabase(), service: createAdminSupabase() }, input);
  if (res.ok) revalidatePath("/finance", "layout");
  return res;
}

export async function verifyPayment(id: string): Promise<ActionResult> {
  await requireAdmin();
  const res = await verifyPaymentWith(await createServerSupabase(), id);
  if (res.ok) revalidatePath("/finance", "layout");
  return res;
}

export async function acknowledgePayment(input: { id: string; ok: boolean; note?: string }): Promise<ActionResult> {
  await requireEmployee();
  const res = await acknowledgePaymentWith(await createServerSupabase(), input);
  if (res.ok) revalidatePath("/payments", "layout");
  return res;
}
