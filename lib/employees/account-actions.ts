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

const emailSchema = z.email().max(254);

/**
 * Change a staff member's sign-in email (admins only). The address lives only in Supabase Auth.
 * Audited without the addresses themselves.
 */
export async function changeEmployeeEmail(employeeId: string, email: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  const next = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!employeeIdSchema.safeParse(employeeId).success) return { ok: false, error: GENERIC_ERROR };
  if (!emailSchema.safeParse(next).success) return { ok: false, error: "Enter a valid email address." };
  const db = createAdminSupabase();
  const { data: account } = await db.from("app_users").select("role").eq("id", employeeId).maybeSingle();
  if (account?.role !== "employee") return { ok: false, error: GENERIC_ERROR };
  const { error } = await db.auth.admin.updateUserById(employeeId, { email: next, email_confirm: true });
  if (error) {
    return error.code === "email_exists"
      ? { ok: false, error: "Another account already uses that email." }
      : { ok: false, error: GENERIC_ERROR };
  }
  await db.from("audit_log").insert({ actor_id: admin.id, action: "employee.email_changed", entity_type: "app_users", entity_id: employeeId, changes: {} });
  revalidatePath("/admin", "layout");
  return { ok: true };
}
