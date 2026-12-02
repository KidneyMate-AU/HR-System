"use server";

import { headers } from "next/headers";
import type { ActionResult } from "@/lib/auth/actions";
import {
  completeActivation,
  completePasswordReset,
  SIGN_IN_AFTERWARDS_FAILED,
  type CompletionResult,
} from "@/lib/auth/activation-service";
import { clientIpFrom } from "@/lib/auth/client-ip";
import { RATE_LIMIT_MESSAGE } from "@/lib/auth/messages";
import { portalFromHeaders } from "@/lib/portal";
import { checkRateLimit } from "@/lib/rate-limit";
import { createServerSupabase } from "@/lib/supabase/server";
import { INVALID_LINK_MESSAGE } from "@/lib/tokens/tokens";

const LIMIT = 10;
const WINDOW_S = 900;
const UNAVAILABLE: ActionResult = { ok: false, error: "Something went wrong. Please try again." };

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Rate-limits by client IP, runs the token-authorised change, then signs this browser
 * in with the new password. Returns null on success so the caller returns the
 * destination for the client to navigate to. Never logs the token, password or email.
 */
async function completeAndSignIn(
  label: string,
  rateKey: "activate" | "reset",
  password: string,
  complete: () => Promise<CompletionResult>,
): Promise<ActionResult | null> {
  try {
    const requestHeaders = await headers();
    // Action ids work on any host; these links exist on the staff portal only.
    if (portalFromHeaders(requestHeaders) !== "staff") return { ok: false, error: INVALID_LINK_MESSAGE };
    const ip = clientIpFrom(requestHeaders);
    if (!(await checkRateLimit(`${rateKey}:${ip}`, LIMIT, WINDOW_S))) {
      return { ok: false, error: RATE_LIMIT_MESSAGE };
    }

    const result = await complete();
    if (!result.ok) return result;

    const supabase = await createServerSupabase();
    const { error } = await supabase.auth.signInWithPassword({ email: result.email, password });
    if (error) {
      console.error(`${label}: signing in afterwards failed`, error.code ?? error.status);
      return { ok: false, error: SIGN_IN_AFTERWARDS_FAILED };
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

  return { ok: true, redirectTo: "/onboarding" };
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

  return { ok: true, redirectTo: "/" };
}
