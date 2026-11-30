import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/lib/auth/actions";
import type { Database } from "@/lib/database.types";
import { DRAFT_KEYS, draftFromProfile } from "@/lib/onboarding/schema";

type Db = SupabaseClient<Database>;

const GENERIC_ERROR = "Something went wrong. Please try again.";

/**
 * Sends a submitted onboarding back to the employee with a note. `db` is the admin's own
 * client (RLS applies, the audit log records them). The draft is rebuilt from the employee's
 * current profile in the same update, so anything the admin changed since the submission
 * isn't overwritten when the employee submits again.
 */
export async function requestCorrectionsWith(db: Db, employeeId: string, note: string): Promise<ActionResult> {
  const { data: account, error: accountError } = await db
    .from("app_users")
    .select("status")
    .eq("id", employeeId)
    .maybeSingle();
  if (accountError) return { ok: false, error: GENERIC_ERROR };
  if (account?.status !== "onboarding") return { ok: false, error: "This employee isn't onboarding." };

  const { data: profile, error: profileError } = await db
    .from("employees")
    .select(DRAFT_KEYS.join(", "))
    .eq("id", employeeId)
    .not("onboarding_submitted_at", "is", null)
    .maybeSingle();
  if (profileError) return { ok: false, error: GENERIC_ERROR };
  if (!profile) return { ok: false, error: "This employee hasn't submitted their onboarding yet." };

  const { data, error } = await db
    .from("employees")
    .update({
      onboarding_correction_note: note,
      onboarding_submitted_at: null,
      onboarding_draft: draftFromProfile(profile as unknown as Record<string, string | null>),
    })
    .eq("id", employeeId)
    .not("onboarding_submitted_at", "is", null)
    .select("id");
  if (error) return { ok: false, error: GENERIC_ERROR };
  if (!data.length) return { ok: false, error: "This employee hasn't submitted their onboarding yet." };
  return { ok: true };
}
