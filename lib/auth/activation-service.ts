import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { passwordProblems } from "@/lib/auth/password-policy";
import type { Database } from "@/lib/database.types";
import { BAN_FOREVER } from "@/lib/employees/account-service";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { checkToken, consumeToken, INVALID_LINK_MESSAGE, type TokenKind } from "@/lib/tokens/tokens";

/**
 * Activation and admin-issued password reset, on the service-role client. Each step is
 * authorised by a verified single-use token, never by a session. The "use server"
 * wrappers in activation-actions.ts add the rate limit, the sign-in and the redirect.
 *
 * Never log the token, the password or the email address here.
 */

type ServiceClient = SupabaseClient<Database>;
type AccountStatus = Database["public"]["Enums"]["account_status"];
type Failure = { ok: false; error: string; fieldErrors?: Record<string, string> };

/** On success, the account's email, for signing the browser in. */
export type CompletionResult = { ok: true; email: string } | Failure;

export const PASSWORDS_DONT_MATCH = "Passwords don't match.";
/** The link is spent but the change didn't finish; only a new link can continue. */
export const USERNAME_MISMATCH =
  "That username doesn't match this invitation. Use the username from your invitation email.";
export const WEAK_PASSWORD_REJECTED = "That password was rejected as too weak. Choose a longer or less common one.";
const GENERIC_RETRY = "Something went wrong. Please try again.";
export const LINK_SPENT_ERROR = "Something went wrong. Ask your administrator for a new link.";
export const RESET_SIGN_OUT_ERROR =
  "Your password was changed, but signing out your other devices didn't finish. Ask your administrator for a new link.";
/** The change is done but this browser isn't signed in; the link can't be used again. */
export const SIGN_IN_AFTERWARDS_FAILED =
  "Your password is set, but we couldn't sign you in. Sign in with your username and new password.";
/** Errors after which the link is spent: the form gives way to the message alone. */
export const FINAL_LINK_ERRORS: readonly string[] = [LINK_SPENT_ERROR, RESET_SIGN_OUT_ERROR, SIGN_IN_AFTERWARDS_FAILED];

const INVALID: Failure = { ok: false, error: INVALID_LINK_MESSAGE };
/** Real tokens are 43 characters (32 bytes, base64url); anything far longer is not one. */
const MAX_TOKEN_LENGTH = 128;

/** Which account statuses a link of each kind may act on. */
const USABLE_STATUSES: Record<TokenKind, readonly AccountStatus[]> = {
  activation: ["invited"],
  password_reset: ["onboarding", "active"],
};

type LinkAccount = { tokenId: string; userId: string; username: string };

/**
 * The employee account behind a live, unused token of `kind`, or null. A token whose
 * account is the wrong role or status counts as invalid, so a suspended or archived
 * account (or an already activated one) can never be acted on through a link.
 */
async function linkAccount(db: ServiceClient, token: string, kind: TokenKind): Promise<LinkAccount | null> {
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  const check = await checkToken(token, kind);
  if (!check.ok) return null;
  const { data, error } = await db
    .from("app_users")
    .select("username, role, status")
    .eq("id", check.userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the link's account (${error.code})`);
  if (!data || data.role !== "employee" || !USABLE_STATUSES[kind].includes(data.status)) return null;
  return { tokenId: check.tokenId, userId: check.userId, username: data.username };
}

/** True when the activation page should show its form for this token. */
export async function isActivationLinkUsable(token: string): Promise<boolean> {
  return (await linkAccount(createAdminSupabase(), token, "activation")) !== null;
}

/** True when the reset page should show its form for this token. */
export async function isResetLinkUsable(token: string): Promise<boolean> {
  return (await linkAccount(createAdminSupabase(), token, "password_reset")) !== null;
}

function passwordFailure(password: string, confirmPassword: string, username: string): Failure | null {
  const problems = passwordProblems(password, username);
  const fieldErrors: Record<string, string> = {};
  if (problems.length > 0) fieldErrors.password = problems.join(" ");
  if (password !== confirmPassword) fieldErrors.confirmPassword = PASSWORDS_DONT_MATCH;
  if (Object.keys(fieldErrors).length === 0) return null;
  return { ok: false, error: problems[0] ?? PASSWORDS_DONT_MATCH, fieldErrors };
}

/** Put the ban back after a half-finished activation. Logged, never thrown. */
async function reBan(db: ServiceClient, userId: string): Promise<void> {
  const { error } = await db.auth.admin.updateUserById(userId, { ban_duration: BAN_FOREVER });
  if (error) console.error("Re-banning after a failed activation failed", userId, error.code ?? error.status);
}

/**
 * Activate an invited account: the username must match the token's account
 * (case-insensitive), then the link is consumed, the password set and the ban lifted,
 * and the account moves invited → onboarding with its one self-service change used.
 * Nothing changes until the token, username and password all check out. Accounts may
 * have been created with no initial password; the initial password is never checked.
 */
export async function completeActivation(input: {
  token: string;
  username: string;
  password: string;
  confirmPassword: string;
}): Promise<CompletionResult> {
  const db = createAdminSupabase();
  const link = await linkAccount(db, input.token, "activation");
  if (!link) return INVALID;
  // The link itself is the secret; a mismatch here is a typo, so say so and keep the link usable.
  if (input.username.trim().toLowerCase() !== link.username.toLowerCase()) {
    return { ok: false, error: USERNAME_MISMATCH, fieldErrors: { username: USERNAME_MISMATCH } };
  }

  const weak = passwordFailure(input.password, input.confirmPassword, link.username);
  if (weak) return weak;

  // Set the password before spending the link, so a password Supabase rejects doesn't burn it.
  const { data: updated, error: authError } = await db.auth.admin.updateUserById(link.userId, {
    password: input.password,
    ban_duration: "none",
  });
  if (authError || !updated.user?.email) {
    console.error("Setting the activation password failed", link.userId, authError?.code ?? "no email");
    await reBan(db, link.userId);
    return authError?.code === "weak_password"
      ? { ok: false, error: WEAK_PASSWORD_REJECTED, fieldErrors: { password: WEAK_PASSWORD_REJECTED } }
      : { ok: false, error: GENERIC_RETRY };
  }
  // Lost a same-person race (double submit): the winner finishes activation, so never re-ban here.
  if (!(await consumeToken(link.tokenId))) return INVALID;

  // Guarded on invited, so an account archived or suspended meanwhile stays that way.
  const { data: rows, error: statusError } = await db
    .from("app_users")
    .update({ status: "onboarding", self_password_changes_used: 1 })
    .eq("id", link.userId)
    .eq("status", "invited")
    .select("id");
  if (statusError || rows.length !== 1) {
    console.error("Moving the account to onboarding failed", link.userId, statusError?.code ?? "status changed");
    await reBan(db, link.userId);
    return { ok: false, error: LINK_SPENT_ERROR };
  }

  return { ok: true, email: updated.user.email };
}

/**
 * Apply an admin-issued reset for an onboarding or active account: consume the link,
 * set the password, then end every existing session. The status and the self-service
 * change count are untouched.
 */
export async function completePasswordReset(input: {
  token: string;
  password: string;
  confirmPassword: string;
}): Promise<CompletionResult> {
  const db = createAdminSupabase();
  const link = await linkAccount(db, input.token, "password_reset");
  if (!link) return INVALID;

  const weak = passwordFailure(input.password, input.confirmPassword, link.username);
  if (weak) return weak;

  if (!(await consumeToken(link.tokenId))) return INVALID;

  const { data: updated, error: authError } = await db.auth.admin.updateUserById(link.userId, {
    password: input.password,
  });
  if (authError || !updated.user?.email) {
    console.error("Setting the reset password failed", link.userId, authError?.code ?? "no email");
    return { ok: false, error: LINK_SPENT_ERROR };
  }

  const { error: revokeError } = await db.rpc("revoke_user_sessions", { p_user: link.userId });
  if (revokeError) {
    console.error("Revoking sessions after a reset failed", link.userId, revokeError.code);
    return { ok: false, error: RESET_SIGN_OUT_ERROR };
  }

  return { ok: true, email: updated.user.email };
}
