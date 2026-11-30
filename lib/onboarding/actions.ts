"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { fromDraft, onboardingPersonalSchema, toDraft, type OnboardingValues } from "@/lib/onboarding/schema";
import { createServerSupabase } from "@/lib/supabase/server";
import { fieldErrorsOf } from "@/lib/validation";

const GENERIC_ERROR = "Something went wrong. Please try again.";
const SUBMIT_INCOMPLETE = "Complete the required fields and upload your resume before submitting.";
const NOT_OPEN = "Onboarding isn't open for changes right now.";

// Server Actions are public endpoints: every argument arrives as whatever the caller sent.
const draftValuesSchema = z.object({
  preferredName: z.string().max(500),
  phone: z.string().max(500),
  dateOfBirth: z.string().max(500),
  addressLine1: z.string().max(500),
  addressLine2: z.string().max(500),
  city: z.string().max(500),
  stateRegion: z.string().max(500),
  postcode: z.string().max(500),
  country: z.string().max(500),
  linkedinUrl: z.string().max(500),
  portfolioUrl: z.string().max(500),
});
const employeeIdSchema = z.uuid();
const noteSchema = z
  .string("Enter a note of 5 to 1000 characters.")
  .trim()
  .min(5, "Enter a note of at least 5 characters.")
  .max(1000, "The note must be 1000 characters or fewer.");

/** Autosave: stores whatever has been typed (formats are checked at submit). */
export async function saveOnboardingDraft(values: OnboardingValues): Promise<ActionResult> {
  await requireEmployee();
  const parsed = draftValuesSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: GENERIC_ERROR };
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("save_onboarding_draft", { p: toDraft(parsed.data) });
  if (error) return { ok: false, error: error.code === "42501" ? NOT_OPEN : GENERIC_ERROR };
  return { ok: true };
}

export async function submitOnboarding(): Promise<ActionResult> {
  const user = await requireEmployee();
  const supabase = await createServerSupabase();

  // The database requires the five fields; the formats (age, phone, country) are checked here.
  const { data: row, error: readError } = await supabase
    .from("employees")
    .select("onboarding_draft")
    .eq("id", user.id)
    .maybeSingle();
  if (readError || !row) return { ok: false, error: GENERIC_ERROR };
  const checked = onboardingPersonalSchema.safeParse(fromDraft(row.onboarding_draft));
  if (!checked.success) {
    return { ok: false, error: SUBMIT_INCOMPLETE, fieldErrors: fieldErrorsOf(checked.error) };
  }

  const { error } = await supabase.rpc("submit_onboarding");
  if (error) {
    if (error.code === "23502") return { ok: false, error: SUBMIT_INCOMPLETE };
    return { ok: false, error: error.code === "42501" ? NOT_OPEN : GENERIC_ERROR };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Sends a submitted onboarding back to the employee with a note. Written under the admin's own RLS. */
export async function requestOnboardingCorrections(employeeId: string, note: string): Promise<ActionResult> {
  await requireAdmin();
  const parsedNote = noteSchema.safeParse(note);
  if (!employeeIdSchema.safeParse(employeeId).success) return { ok: false, error: GENERIC_ERROR };
  if (!parsedNote.success) return { ok: false, error: parsedNote.error.issues[0]?.message ?? GENERIC_ERROR };

  const supabase = await createServerSupabase();
  const { data: account, error: accountError } = await supabase
    .from("app_users")
    .select("status")
    .eq("id", employeeId)
    .maybeSingle();
  if (accountError) return { ok: false, error: GENERIC_ERROR };
  if (account?.status !== "onboarding") return { ok: false, error: "This employee isn't onboarding." };

  const { data, error } = await supabase
    .from("employees")
    .update({ onboarding_correction_note: parsedNote.data, onboarding_submitted_at: null })
    .eq("id", employeeId)
    .not("onboarding_submitted_at", "is", null)
    .select("id");
  if (error) return { ok: false, error: GENERIC_ERROR };
  if (!data.length) return { ok: false, error: "This employee hasn't submitted their onboarding yet." };
  revalidatePath("/admin", "layout");
  return { ok: true };
}
