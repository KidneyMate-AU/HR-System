"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/auth/actions";
import { completeActivation, completePasswordReset, type CompletionResult } from "@/lib/auth/activation-service";
import { clientIpFrom } from "@/lib/auth/client-ip";
import { RATE_LIMIT_MESSAGE } from "@/lib/auth/messages";
import { checkRateLimit } from "@/lib/rate-limit";
import { createServerSupabase } from "@/lib/supabase/server";

const LIMIT = 10;
const WINDOW_S = 900;
const UNAVAILABLE: ActionResult = { ok: false, error: "Something went wrong. Please try again." };
const SIGN_IN_AFTERWARDS_FAILED: ActionResult = {
  ok: false,
  error: "Your password is set, but we couldn't sign you in. Sign in with your username and new password.",
};

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Rate-limits by client IP, runs the token-authorised change, then signs this browser
 * in with the new password. Returns null on success so the caller redirects outside
 * the try (Next's redirect throws). Never logs the token, password or email.
 */
async function completeAndSignIn(
  label: string,
  rateKey: "activate" | "reset",
  password: string,
  complete: () => Promise<CompletionResult>,
): Promise<ActionResult | null> {
  try {
    const ip = clientIpFrom(await headers());
    if (!(await checkRateLimit(`${rateKey}:${ip}`, LIMIT, WINDOW_S))) {
      return { ok: false, error: RATE_LIMIT_MESSAGE };
    }

    const result = await complete();
    if (!result.ok) return result;

    const supabase = await createServerSupabase();
    const { error } = await supabase.auth.signInWithPassword({ email: result.email, password });
    if (error) {
      console.error(`${label}: signing in afterwards failed`, error.code ?? error.status);
      return SIGN_IN_AFTERWARDS_FAILED;
    }
    return null;
  } catch (err) {
    console.error(`${label} failed`, err instanceof Error ? err.message : "unknown error");
    return UNAVAILABLE;
  }
}

export async function activateAccount(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const password = field(form, "password");
  const outcome = await completeAndSignIn("activateAccount", "activate", password, () =>
    completeActivation({
      token: field(form, "token"),
      username: field(form, "username"),
      password,
      confirmPassword: field(form, "confirmPassword"),
    }),
  );
  if (outcome) return outcome;

  redirect("/onboarding");
}

export async function resetPassword(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const password = field(form, "password");
  const outcome = await completeAndSignIn("resetPassword", "reset", password, () =>
    completePasswordReset({
      token: field(form, "token"),
      password,
      confirmPassword: field(form, "confirmPassword"),
    }),
  );
  if (outcome) return outcome;

  redirect("/");
}
