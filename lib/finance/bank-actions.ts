"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { bankDetailsSchema, openBankDetails, sealBankDetails, type BankDetails } from "@/lib/finance/bank-details";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { fieldErrorsOf } from "@/lib/validation";

const GENERIC_ERROR = "Something went wrong. Please try again.";
const str = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === "string" ? v : undefined;
};

/** A contractor asks to change their own payment details; an admin must approve it. */
export async function requestBankChange(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const user = await requireEmployee();
  const supabase = await createServerSupabase();
  const { data: emp } = await supabase.from("employees").select("engagement_type").eq("id", user.id).maybeSingle();
  if (emp?.engagement_type !== "contractor") return { ok: false, error: GENERIC_ERROR };

  const parsed = bankDetailsSchema.safeParse({
    holderName: str(form, "holderName"),
    bankName: str(form, "bankName"),
    branch: str(form, "branch") ?? "",
    accountNumber: str(form, "accountNumber"),
    swiftBic: str(form, "swiftBic") ?? "",
    routing: str(form, "routing") ?? "",
  });
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };

  const { ciphertext, last4 } = sealBankDetails(parsed.data);
  const { error } = await createAdminSupabase()
    .from("bank_detail_changes")
    .insert({ employee_id: user.id, ciphertext, last4, requested_by: user.id });
  if (error) {
    return {
      ok: false,
      error: error.code === "23505" ? "A change is already waiting for approval." : GENERIC_ERROR,
    };
  }
  revalidatePath("/profile");
  return { ok: true };
}

export async function decideBankChange(id: string, approve: boolean, note?: string): Promise<ActionResult> {
  await requireAdmin();
  if (!z.uuid().safeParse(id).success) return { ok: false, error: GENERIC_ERROR };
  const { error } = await (await createServerSupabase()).rpc("decide_bank_change", {
    p_id: id,
    p_approve: approve,
    p_note: note?.slice(0, 1000),
  });
  if (error) return { ok: false, error: error.code === "55000" ? error.message : GENERIC_ERROR };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** Shows the approved details to an admin. The audit row is written first and holds no values. */
export async function revealBankDetails(employeeId: string): Promise<{ ok: true; details: BankDetails } | { ok: false; error: string }> {
  const admin = await requireAdmin();
  if (!z.uuid().safeParse(employeeId).success) return { ok: false, error: GENERIC_ERROR };
  const service = createAdminSupabase();
  const { data } = await service.from("bank_details").select("ciphertext").eq("employee_id", employeeId).maybeSingle();
  if (!data) return { ok: false, error: "No approved bank details." };
  const { error } = await service
    .from("audit_log")
    .insert({ actor_id: admin.id, action: "bank_details.reveal", entity_type: "bank_details", entity_id: employeeId, changes: {} });
  if (error) return { ok: false, error: GENERIC_ERROR };
  try {
    return { ok: true, details: openBankDetails(data.ciphertext) };
  } catch {
    return { ok: false, error: GENERIC_ERROR };
  }
}
