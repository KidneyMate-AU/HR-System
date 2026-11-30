"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import {
  changeAccountStatus,
  GENERIC_ERROR,
  resendActivationLink,
  sendPasswordResetLink,
  type LinkDelivery,
} from "@/lib/employees/account-service";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

// Server Actions are public endpoints: arguments arrive as whatever the caller sent.
const employeeIdSchema = z.uuid();
const statusChangeSchema = z.enum(["active", "suspended", "archived", "restore"]);

type LinkActionResult = ActionResult & { delivery?: LinkDelivery };

export async function resendActivation(employeeId: string): Promise<LinkActionResult> {
  const admin = await requireAdmin();
  if (!employeeIdSchema.safeParse(employeeId).success) return { ok: false, error: GENERIC_ERROR };
  const res = await resendActivationLink(createAdminSupabase(), employeeId, admin.id);
  return res.ok ? { ok: true, delivery: res.delivery } : { ok: false, error: res.error };
}

export async function sendPasswordReset(employeeId: string): Promise<LinkActionResult> {
  const admin = await requireAdmin();
  if (!employeeIdSchema.safeParse(employeeId).success) return { ok: false, error: GENERIC_ERROR };
  const res = await sendPasswordResetLink(createAdminSupabase(), employeeId, admin.id);
  return res.ok ? { ok: true, delivery: res.delivery } : { ok: false, error: res.error };
}

export async function setAccountStatus(
  employeeId: string,
  next: "active" | "suspended" | "archived" | "restore",
): Promise<ActionResult> {
  await requireAdmin();
  const parsedNext = statusChangeSchema.safeParse(next);
  if (!employeeIdSchema.safeParse(employeeId).success || !parsedNext.success) {
    return { ok: false, error: GENERIC_ERROR };
  }
  const res = await changeAccountStatus(createAdminSupabase(), employeeId, parsedNext.data, await createServerSupabase());
  revalidatePath("/admin", "layout");
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}
