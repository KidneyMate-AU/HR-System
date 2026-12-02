"use server";

import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { getCurrentAppUser } from "@/lib/auth/guards";
import { isAuthServiceError, RATE_LIMIT_MESSAGE, SIGN_IN_UNAVAILABLE } from "@/lib/auth/messages";
import { checkRateLimit } from "@/lib/rate-limit";
import { createServerSupabase } from "@/lib/supabase/server";

export type MfaState =
  | { kind: "enroll"; factorId: string; qrCode: string; secret: string }
  | { kind: "challenge"; factorId: string };

/** What the MFA panel loads: a state to show, or an infrastructure failure to offer a retry for. */
export type MfaLoadResult = MfaState | { kind: "error"; error: string } | { kind: "redirect"; redirectTo: string };

const CODE_FAILED = "That code didn't work. Check your authenticator app and try again.";

const verifySchema = z.object({
  factorId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
});

/**
 * Every MFA action runs only for a signed-in, active admin; anyone else goes back to sign-in.
 * Returns null for "not allowed" and throws on an infrastructure failure, so callers can
 * catch the failure and still return a destination.
 */
async function signedInAdminId(): Promise<string | null> {
  const user = await getCurrentAppUser();
  if (!user || user.role !== "admin" || user.status !== "active") return null;
  return user.id;
}

/**
 * Supabase returns the QR as `data:image/svg+xml;utf-8,<svg …>` with raw markup.
 * Escape only what could break a data URL (`%`, `#`, line breaks): the SVG is large,
 * and base64 or full percent-encoding would grow it by a third or more.
 */
function encodeSvgDataUrl(qrCode: string): string {
  const comma = qrCode.indexOf(",");
  if (comma === -1) return qrCode;
  const head = qrCode.slice(0, comma);
  const body = qrCode.slice(comma + 1);
  if (head.includes(";base64") || !body.trimStart().startsWith("<")) return qrCode;
  const escaped = body.replace(/[%#\r\n]/g, (c) => encodeURIComponent(c));
  return `data:image/svg+xml;charset=utf-8,${escaped}`;
}

/**
 * A verified TOTP factor means challenge; otherwise start a fresh enrolment.
 * Enrolling has side effects (a new factor and secret each call), so this must not
 * run during a server render: any re-render (a refresh, or an action that the proxy's
 * periodic activity-cookie rewrite marks as revalidating) would swap the QR under the
 * user. The MFA panel calls it once per mount instead.
 */
export async function getMfaState(): Promise<MfaLoadResult> {
  let userId: string | null;
  try {
    userId = await signedInAdminId();
  } catch (err) {
    console.error("getMfaState failed", err);
    return { kind: "error", error: SIGN_IN_UNAVAILABLE };
  }
  if (!userId) return { kind: "redirect", redirectTo: "/login" };

  try {
    return await loadMfaState();
  } catch (err) {
    console.error("getMfaState failed", err);
    return { kind: "error", error: SIGN_IN_UNAVAILABLE };
  }
}

async function loadMfaState(): Promise<MfaState> {
  const supabase = await createServerSupabase();

  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) throw new Error(`Could not load MFA factors: ${listError.message}`);

  const verified = factors.totp[0];
  if (verified) return { kind: "challenge", factorId: verified.id };

  // Abandoned enrolments would block a new one with the same friendly name.
  for (const factor of factors.all) {
    if (factor.factor_type === "totp" && factor.status !== "verified") {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "Authenticator",
  });
  if (error || !data) throw new Error(`Could not start MFA enrolment: ${error?.message ?? "no data"}`);

  return {
    kind: "enroll",
    factorId: data.id,
    qrCode: encodeSvgDataUrl(data.totp.qr_code),
    secret: data.totp.secret,
  };
}

export async function verifyMfa(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let userId: string | null;
  try {
    userId = await signedInAdminId();
  } catch (err) {
    console.error("verifyMfa failed", err);
    return { ok: false, error: SIGN_IN_UNAVAILABLE };
  }
  if (!userId) return { ok: true, redirectTo: "/login" };

  let outcome: ActionResult | null;
  try {
    outcome = await checkAndVerify(userId, form);
  } catch (err) {
    console.error("verifyMfa failed", err);
    outcome = { ok: false, error: SIGN_IN_UNAVAILABLE };
  }
  if (outcome) return outcome;

  return { ok: true, redirectTo: "/" };
}

/** Null when the code was accepted (the session is now aal2). */
async function checkAndVerify(userId: string, form: FormData): Promise<ActionResult | null> {
  if (!(await checkRateLimit(`mfa:${userId}`, 5, 900))) {
    return { ok: false, error: RATE_LIMIT_MESSAGE };
  }

  const parsed = verifySchema.safeParse({
    factorId: form.get("factorId"),
    code: String(form.get("code") ?? "").replace(/\s+/g, ""),
  });
  if (!parsed.success) return { ok: false, error: CODE_FAILED };

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: parsed.data.factorId,
    code: parsed.data.code,
  });
  if (error) return { ok: false, error: isAuthServiceError(error) ? SIGN_IN_UNAVAILABLE : CODE_FAILED };
  return null;
}
