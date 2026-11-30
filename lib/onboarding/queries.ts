import "server-only";
import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";

export type OnboardingState = {
  submittedAt: string | null;
  correctionNote: string | null;
  draft: unknown;
};

/** The signed-in employee's onboarding fields (RLS: their own row). Cached per request. */
export const getMyOnboardingState = cache(async (userId: string): Promise<OnboardingState> => {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("employees")
    .select("onboarding_submitted_at, onboarding_correction_note, onboarding_draft")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load onboarding: ${error.message}`);
  return {
    submittedAt: data?.onboarding_submitted_at ?? null,
    correctionNote: data?.onboarding_correction_note ?? null,
    draft: data?.onboarding_draft ?? {},
  };
});

/** Counts for the admin Overview "Action required" list. */
export async function getActionCounts(): Promise<{ awaitingReview: number; invited: number }> {
  const supabase = await createServerSupabase();
  const [review, invited] = await Promise.all([
    supabase
      .from("employees")
      .select("id, app_users!inner(status)", { count: "exact", head: true })
      .eq("app_users.status", "onboarding")
      .not("onboarding_submitted_at", "is", null),
    supabase.from("app_users").select("id", { count: "exact", head: true }).eq("role", "employee").eq("status", "invited"),
  ]);
  if (review.error || invited.error) throw new Error("Could not load action counts.");
  return { awaitingReview: review.count ?? 0, invited: invited.count ?? 0 };
}
