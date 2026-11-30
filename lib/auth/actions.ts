"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { resolveStaffLogin } from "@/lib/auth/staff-login";
import { ADMIN_ACTIVITY_COOKIE } from "@/lib/portal";
import { checkRateLimit } from "@/lib/rate-limit";
import { ADMIN_ACTIVITY_COOKIE_OPTIONS } from "@/lib/supabase/env";
import { createServerSupabase } from "@/lib/supabase/server";

export type ActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const WINDOW_S = 900;
const RATE_LIMIT_MESSAGE = "Too many attempts. Please wait a few minutes and try again.";

const staffSchema = z.object({
  username: z.string().trim().min(1, "Enter your username.").max(64),
  password: z.string().min(1, "Enter your password.").max(256),
});
const adminSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(256),
  password: z.string().min(1, "Enter your password.").max(256),
});

function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

async function clientIp(): Promise<string> {
  const forwarded = (await headers()).get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}

async function overLimit(identifierKey: string): Promise<boolean> {
  const ip = await clientIp();
  const [identifierOk, ipOk] = await Promise.all([
    checkRateLimit(identifierKey, 5, WINDOW_S),
    checkRateLimit(`signin:ip:${ip}`, 30, WINDOW_S),
  ]);
  return !(identifierOk && ipOk);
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

  if (await overLimit(`signin:staff:${username.toLowerCase()}`)) {
    return { ok: false, error: RATE_LIMIT_MESSAGE };
  }

  const login = await resolveStaffLogin(username);
  if (!login) return fail;

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithPassword({ email: login.email, password });
  if (error) return fail;

  redirect("/");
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

  if (await overLimit(`signin:admin:${email.toLowerCase()}`)) {
    return { ok: false, error: RATE_LIMIT_MESSAGE };
  }

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return fail;

  const { data: row } = await supabase
    .from("app_users")
    .select("role, status")
    .eq("id", data.user.id)
    .maybeSingle();
  if (!row || row.role !== "admin" || row.status !== "active") {
    await supabase.auth.signOut();
    return fail;
  }

  (await cookies()).set(ADMIN_ACTIVITY_COOKIE, String(Date.now()), ADMIN_ACTIVITY_COOKIE_OPTIONS);
  redirect("/mfa");
}

export async function signOut(): Promise<void> {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  redirect("/login");
}
