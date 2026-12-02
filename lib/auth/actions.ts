"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";
import { clientIpFrom } from "@/lib/auth/client-ip";
import { isAuthServiceError, RATE_LIMIT_MESSAGE, SIGN_IN_UNAVAILABLE } from "@/lib/auth/messages";
import { resolveStaffLogin } from "@/lib/auth/staff-login";
import { ADMIN_ACTIVITY_COOKIE } from "@/lib/portal";
import { checkRateLimit } from "@/lib/rate-limit";
import { ADMIN_ACTIVITY_COOKIE_OPTIONS } from "@/lib/supabase/env";
import { createServerSupabase } from "@/lib/supabase/server";
import { fieldErrorsOf } from "@/lib/validation";

export type ActionResult =
  | { ok: true; redirectTo?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const WINDOW_S = 900;
const UNAVAILABLE: ActionResult = { ok: false, error: SIGN_IN_UNAVAILABLE };

const staffSchema = z.object({
  username: z.string().trim().min(1, "Enter your username.").max(64),
  password: z.string().min(1, "Enter your password.").max(256),
});
const adminSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(256),
  password: z.string().min(1, "Enter your password.").max(256),
});

async function overLimit(identifierKey: string): Promise<boolean> {
  const ip = clientIpFrom(await headers());
  const [identifierOk, ipOk] = await Promise.all([
    checkRateLimit(identifierKey, 5, WINDOW_S),
    checkRateLimit(`signin:ip:${ip}`, 30, WINDOW_S),
  ]);
  return !(identifierOk && ipOk);
}

/**
 * Runs a sign-in attempt and turns an infrastructure failure (database, rate limiter,
 * Supabase unreachable) into the "try again shortly" message. The attempt returns null
 * on success; the caller then returns the destination, which the client navigates to (a server-side redirect() makes Next fetch the target internally, which loops on Netlify).
 */
async function attempt(label: string, run: () => Promise<ActionResult | null>): Promise<ActionResult | null> {
  try {
    return await run();
  } catch (err) {
    console.error(`${label} failed`, err);
    return UNAVAILABLE;
  }
}

export async function signInStaff(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const parsed = staffSchema.safeParse({
    username: form.get("username"),
    password: form.get("password"),
  });
  if (!parsed.success) {
    return { ok: false, error: "Incorrect username or password.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const { username, password } = parsed.data;
  const fail: ActionResult = { ok: false, error: "Incorrect username or password." };

  const outcome = await attempt("signInStaff", async () => {
    if (await overLimit(`signin:staff:${username.toLowerCase()}`)) {
      return { ok: false, error: RATE_LIMIT_MESSAGE };
    }

    const login = await resolveStaffLogin(username);
    if (!login) return fail;

    const supabase = await createServerSupabase();
    const { error } = await supabase.auth.signInWithPassword({ email: login.email, password });
    if (error) return isAuthServiceError(error) ? UNAVAILABLE : fail;
    return null;
  });
  if (outcome) return outcome;

  return { ok: true, redirectTo: "/" };
}

export async function signInAdmin(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const parsed = adminSchema.safeParse({
    email: form.get("email"),
    password: form.get("password"),
  });
  if (!parsed.success) {
    return { ok: false, error: "Incorrect email or password.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const { email, password } = parsed.data;
  const fail: ActionResult = { ok: false, error: "Incorrect email or password." };

  const outcome = await attempt("signInAdmin", async () => {
    if (await overLimit(`signin:admin:${email.toLowerCase()}`)) {
      return { ok: false, error: RATE_LIMIT_MESSAGE };
    }

    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return isAuthServiceError(error) ? UNAVAILABLE : fail;
    if (!data.user) return fail;

    const { data: row, error: rowError } = await supabase
      .from("app_users")
      .select("role, status")
      .eq("id", data.user.id)
      .maybeSingle();
    if (rowError || !row || row.role !== "admin" || row.status !== "active") {
      // Local scope clears this device's cookies even if Supabase can't be reached.
      await supabase.auth.signOut({ scope: "local" });
      return rowError ? UNAVAILABLE : fail;
    }

    (await cookies()).set(ADMIN_ACTIVITY_COOKIE, String(Date.now()), ADMIN_ACTIVITY_COOKIE_OPTIONS);
    return null;
  });
  if (outcome) return outcome;

  return { ok: true, redirectTo: "/mfa" };
}

/** Signs this device out. Local scope clears the cookies even when Supabase is unreachable. */
export async function signOut(): Promise<ActionResult> {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut({ scope: "local" });
  return { ok: true, redirectTo: "/login" };
}
