import "server-only";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { generateUsername } from "@/lib/auth/username";
import { getBranding } from "@/lib/branding";
import type { Database } from "@/lib/database.types";
import { isEmailConfigured, sendEmail } from "@/lib/email/send";
import { renderEmail, type EmailTemplateKey } from "@/lib/email/templates";
import { newEmployeeSchema, type NewEmployeeInput } from "@/lib/employees/schema";
import { requireEnv } from "@/lib/supabase/env";
import { issueToken, type TokenKind } from "@/lib/tokens/tokens";
import { fieldErrorsOf } from "@/lib/validation";

/**
 * Employee account lifecycle on the service-role client. Callers must already have
 * checked that the request comes from an admin (the "use server" wrappers call
 * requireAdmin() first); integration tests call these directly.
 */

type ServiceClient = SupabaseClient<Database>;
type AccountStatus = Database["public"]["Enums"]["account_status"];

/**
 * `reason` tells the admin why they hold a link: email isn't configured (the default) or
 * a send failed after the token was issued. Either way the link is the only copy.
 */
export type LinkDelivery =
  | { emailed: true }
  | { emailed: false; link: string; reason?: "not_configured" | "failed" };
export type AccountStatusChange = "active" | "suspended" | "archived" | "restore";

type Failure = { ok: false; error: string; fieldErrors?: Record<string, string> };
export type CreateEmployeeResult = { ok: true; employeeId: string; delivery: LinkDelivery } | Failure;
export type LinkResult = { ok: true; delivery: LinkDelivery } | Failure;
export type StatusResult = { ok: true } | Failure;

/** Invited, suspended and archived accounts are banned for 100 years. */
export const BAN_FOREVER = "876000h";

export const GENERIC_ERROR = "Something went wrong. Please try again.";
export const DUPLICATE_EMAIL = "An account with that email already exists.";
export const DUPLICATE_EMPLOYEE_CODE = "That employee ID is already in use.";
export const NON_LATIN_NAME = "Enter the name using English letters (A–Z) so a username can be created.";
export const ARCHIVED_RESTORE = "Archived accounts can't be restored.";
const NOT_FOUND = "That employee couldn't be found.";
const CHANGED_MEANWHILE = "This account was changed by someone else. Reload the page and try again.";
const SIGN_IN_NOT_BLOCKED =
  "The status was saved, but signing the employee out didn't finish. Try again to complete it.";

const LINKS: Record<TokenKind, { path: string; template: EmailTemplateKey; field: string; expiresIn: string }> = {
  activation: {
    path: "/activate",
    template: "account_activation",
    field: "activation_link",
    expiresIn: "72 hours",
  },
  password_reset: {
    path: "/reset-password",
    template: "password_reset",
    field: "reset_link",
    expiresIn: "1 hour",
  },
};

function staffOrigin(): string {
  return requireEnv("NEXT_PUBLIC_STAFF_ORIGIN", process.env.NEXT_PUBLIC_STAFF_ORIGIN).replace(/\/+$/, "");
}

function violates(error: PostgrestError | null, constraint: string): boolean {
  return error?.code === "23505" && `${error.message} ${error.details ?? ""}`.includes(constraint);
}

/**
 * Issue a token of `kind` and email the link, or hand the link back for the admin to
 * copy when email isn't configured or the send failed (the token is already issued, so
 * the link is returned rather than lost). The raw token never leaves this function otherwise.
 */
async function deliverLink(
  kind: TokenKind,
  user: { id: string; email: string; fullName: string; username: string },
  createdBy: string,
  origin: string,
): Promise<{ ok: true; delivery: LinkDelivery } | { ok: false; reason: "token" }> {
  const spec = LINKS[kind];
  let token: string;
  try {
    token = (await issueToken(user.id, kind, createdBy)).token;
  } catch (err) {
    console.error(`Could not issue ${kind} token`, err instanceof Error ? err.message : err);
    return { ok: false, reason: "token" };
  }
  const link = `${origin}${spec.path}?token=${encodeURIComponent(token)}`;
  if (!isEmailConfigured()) return { ok: true, delivery: { emailed: false, link, reason: "not_configured" } };

  try {
    const { orgName } = await getBranding();
    const email = await renderEmail(spec.template, {
      employee_name: user.fullName,
      username: user.username,
      org_name: orgName,
      [spec.field]: link,
      expires_in: spec.expiresIn,
    });
    const sent = await sendEmail({ to: user.email, ...email });
    if (sent.sent) return { ok: true, delivery: { emailed: true } };
    if (sent.reason === "not_configured") return { ok: true, delivery: { emailed: false, link, reason: "not_configured" } };
  } catch {
    // Reported as an email failure below.
  }
  // Never log the provider message, address or body.
  console.error(`Sending the ${kind} email failed`);
  return { ok: true, delivery: { emailed: false, link, reason: "failed" } };
}

/** The staff origin, or null (logged) when it isn't configured. */
function resolveStaffOrigin(): string | null {
  try {
    return staffOrigin();
  } catch {
    console.error("NEXT_PUBLIC_STAFF_ORIGIN is not set; links can't be created");
    return null;
  }
}

async function rollBackCreation(client: ServiceClient, userId: string, rows: { employee: boolean; appUser: boolean }) {
  try {
    if (rows.employee) await client.from("employees").delete().eq("id", userId);
    if (rows.appUser) await client.from("app_users").delete().eq("id", userId);
    const { error } = await client.auth.admin.deleteUser(userId);
    if (error) throw error;
  } catch (err) {
    console.error("Rolling back a failed employee creation failed", userId, err instanceof Error ? err.message : err);
  }
}

export async function createEmployeeRecord(
  client: ServiceClient,
  input: NewEmployeeInput,
  createdBy: string,
): Promise<CreateEmployeeResult> {
  const parsed = newEmployeeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const v = parsed.data;

  let base: string;
  try {
    base = generateUsername(v.fullName, new Set());
  } catch {
    return { ok: false, error: NON_LATIN_NAME, fieldErrors: { fullName: NON_LATIN_NAME } };
  }

  const [codeTaken, department, similar] = await Promise.all([
    client.from("employees").select("id").eq("employee_code", v.employeeCode).limit(1),
    client.from("departments").select("id").eq("id", v.departmentId).is("archived_at", null).maybeSingle(),
    // `base` is only ASCII letters and digits, so it has no LIKE wildcards to escape.
    client.from("app_users").select("username").ilike("username", `${base}%`),
  ]);
  if (codeTaken.error || department.error || similar.error) return { ok: false, error: GENERIC_ERROR };
  if (codeTaken.data.length > 0) {
    return { ok: false, error: DUPLICATE_EMPLOYEE_CODE, fieldErrors: { employeeCode: DUPLICATE_EMPLOYEE_CODE } };
  }
  if (!department.data) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: { departmentId: "Choose a department." } };
  }
  const username = generateUsername(v.fullName, new Set(similar.data.map((r) => r.username.toLowerCase())));

  // Fail on a misconfiguration before anything is created.
  const origin = resolveStaffOrigin();
  if (!origin) return { ok: false, error: GENERIC_ERROR };

  // The initial password is the username (R§4), so the account is banned until activation.
  const account = { email: v.email, email_confirm: true, ban_duration: BAN_FOREVER };
  let { data: created, error: createError } = await client.auth.admin.createUser({ ...account, password: username });
  if (createError?.code === "weak_password") {
    // Controller ruling (Phase 2 Task 4 review): keep password = username, but when the
    // project's password policy rejects it, create the account with no password. It
    // stays banned, and activation sets a password without checking the initial one.
    ({ data: created, error: createError } = await client.auth.admin.createUser(account));
  }
  if (createError || !created.user) {
    if (createError?.code === "email_exists" || createError?.code === "user_already_exists") {
      return { ok: false, error: DUPLICATE_EMAIL, fieldErrors: { email: DUPLICATE_EMAIL } };
    }
    console.error("Creating the auth user failed", createError?.code ?? "no user");
    return { ok: false, error: GENERIC_ERROR };
  }
  const userId = created.user.id;

  const { error: appUserError } = await client.from("app_users").insert({
    id: userId,
    role: "employee",
    username,
    full_name: v.fullName,
    status: "invited",
  });
  if (appUserError) {
    await rollBackCreation(client, userId, { employee: false, appUser: false });
    if (violates(appUserError, "app_users_username_lower_key")) {
      return { ok: false, error: "Someone else just took that username. Please try again." };
    }
    return { ok: false, error: GENERIC_ERROR };
  }

  const { error: employeeError } = await client.from("employees").insert({
    id: userId,
    employee_code: v.employeeCode,
    job_title: v.jobTitle,
    department_id: v.departmentId,
    start_date: v.startDate,
    engagement_type: v.engagementType,
  });
  if (employeeError) {
    await rollBackCreation(client, userId, { employee: false, appUser: true });
    if (violates(employeeError, "employees_employee_code_key")) {
      return { ok: false, error: DUPLICATE_EMPLOYEE_CODE, fieldErrors: { employeeCode: DUPLICATE_EMPLOYEE_CODE } };
    }
    return { ok: false, error: GENERIC_ERROR };
  }

  const delivered = await deliverLink(
    "activation",
    { id: userId, email: v.email, fullName: v.fullName, username },
    createdBy,
    origin,
  );
  if (!delivered.ok) {
    await rollBackCreation(client, userId, { employee: true, appUser: true });
    return { ok: false, error: GENERIC_ERROR };
  }
  return { ok: true, employeeId: userId, delivery: delivered.delivery };
}

type EmployeeAccount = {
  id: string;
  fullName: string;
  username: string;
  status: AccountStatus;
  statusBeforeSuspension: AccountStatus | null;
  onboardingSubmittedAt: string | null;
};

/** The employee's account row (never an admin's), or null when there is none. */
async function loadEmployeeAccount(client: ServiceClient, employeeId: string): Promise<EmployeeAccount | null> {
  const { data, error } = await client
    .from("app_users")
    .select("id, full_name, username, status, status_before_suspension, role, employees(onboarding_submitted_at)")
    .eq("id", employeeId)
    .eq("role", "employee")
    .maybeSingle();
  if (error) throw new Error(`Could not load the employee account: ${error.message}`);
  if (!data) return null;
  const employee = Array.isArray(data.employees) ? data.employees[0] : data.employees;
  return {
    id: data.id,
    fullName: data.full_name,
    username: data.username,
    status: data.status,
    statusBeforeSuspension: data.status_before_suspension,
    onboardingSubmittedAt: employee?.onboarding_submitted_at ?? null,
  };
}

async function sendLink(
  client: ServiceClient,
  employeeId: string,
  createdBy: string,
  kind: TokenKind,
  allowed: readonly AccountStatus[],
  wrongStatus: string,
): Promise<LinkResult> {
  let account: EmployeeAccount | null;
  try {
    account = await loadEmployeeAccount(client, employeeId);
  } catch {
    return { ok: false, error: GENERIC_ERROR };
  }
  if (!account) return { ok: false, error: NOT_FOUND };
  if (!allowed.includes(account.status)) return { ok: false, error: wrongStatus };
  const origin = resolveStaffOrigin();
  if (!origin) return { ok: false, error: GENERIC_ERROR };

  const { data, error } = await client.auth.admin.getUserById(employeeId);
  if (error || !data.user?.email) return { ok: false, error: GENERIC_ERROR };

  const delivered = await deliverLink(
    kind,
    { id: account.id, email: data.user.email, fullName: account.fullName, username: account.username },
    createdBy,
    origin,
  );
  if (!delivered.ok) return { ok: false, error: GENERIC_ERROR };
  return { ok: true, delivery: delivered.delivery };
}

/** A fresh activation link (the earlier one stops working). Invited accounts only. */
export function resendActivationLink(client: ServiceClient, employeeId: string, createdBy: string) {
  return sendLink(
    client,
    employeeId,
    createdBy,
    "activation",
    ["invited"],
    "Activation links can only be sent to invited accounts.",
  );
}

/** An admin-issued, one-hour password reset link. Onboarding and active accounts only. */
export function sendPasswordResetLink(client: ServiceClient, employeeId: string, createdBy: string) {
  return sendLink(
    client,
    employeeId,
    createdBy,
    "password_reset",
    ["onboarding", "active"],
    "Password reset links can only be sent to onboarding or active accounts.",
  );
}

/**
 * Ban the auth user, end every session and void every unused activation or reset link
 * (an archived invited employee must not be able to activate). False on any failure.
 */
async function blockSignIn(client: ServiceClient, userId: string): Promise<boolean> {
  const { error: banError } = await client.auth.admin.updateUserById(userId, { ban_duration: BAN_FOREVER });
  if (banError) {
    console.error("Banning the auth user failed", userId, banError.code ?? banError.status);
    return false;
  }
  const { error: revokeError } = await client.rpc("revoke_user_sessions", { p_user: userId });
  if (revokeError) {
    console.error("Revoking sessions failed", userId, revokeError.code);
    return false;
  }
  const { error: tokenError } = await client
    .from("auth_tokens")
    .update({ used_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("used_at", null);
  if (tokenError) {
    console.error("Voiding outstanding links failed", userId, tokenError.code);
    return false;
  }
  return true;
}

/**
 * Moves an employee account along the allowed transitions:
 *   active | onboarding → suspended (remembering which), suspended → that status again,
 *   anything but archived → archived, onboarding (submitted) → active.
 *
 * The status rows (`app_users`) are written with `userDb`, the admin's own RLS client, so
 * the audit log records who made the change. The service-role `client` is used for the
 * ban, session revocation and voiding links, which the admin's client can't do.
 *
 * Suspend and archive write the status first, guarded on the status just read so a
 * concurrent change can't be overwritten, then ban and revoke sessions. If blocking
 * sign-in fails the status stays (the database already refuses the account), and
 * repeating the same action re-applies the ban and revocation.
 */
export async function changeAccountStatus(
  client: ServiceClient,
  employeeId: string,
  next: AccountStatusChange,
  userDb: ServiceClient,
): Promise<StatusResult> {
  let account: EmployeeAccount | null;
  try {
    account = await loadEmployeeAccount(client, employeeId);
  } catch {
    return { ok: false, error: GENERIC_ERROR };
  }
  if (!account) return { ok: false, error: NOT_FOUND };
  const current = account.status;

  const transition = async (patch: Database["public"]["Tables"]["app_users"]["Update"]): Promise<StatusResult> => {
    const { data, error } = await userDb
      .from("app_users")
      .update(patch)
      .eq("id", employeeId)
      .eq("status", current)
      .select("id");
    if (error) return { ok: false, error: GENERIC_ERROR };
    if (!data.length) return { ok: false, error: CHANGED_MEANWHILE };
    return { ok: true };
  };

  switch (next) {
    case "suspended": {
      // Already suspended: only re-apply the ban (a retry after a partial failure).
      if (current !== "suspended") {
        if (current !== "active" && current !== "onboarding") {
          return { ok: false, error: "Only active or onboarding accounts can be suspended." };
        }
        const saved = await transition({ status: "suspended", status_before_suspension: current });
        if (!saved.ok) return saved;
      }
      return (await blockSignIn(client, employeeId)) ? { ok: true } : { ok: false, error: SIGN_IN_NOT_BLOCKED };
    }

    case "archived": {
      // Already archived: nothing changes except re-applying the ban (see above).
      if (current !== "archived") {
        const saved = await transition({ status: "archived" });
        if (!saved.ok) return saved;
      }
      return (await blockSignIn(client, employeeId)) ? { ok: true } : { ok: false, error: SIGN_IN_NOT_BLOCKED };
    }

    case "restore": {
      if (current === "archived") return { ok: false, error: ARCHIVED_RESTORE };
      if (current !== "suspended") return { ok: false, error: "Only suspended accounts can be restored." };
      const previous = account.statusBeforeSuspension;
      if (previous !== "active" && previous !== "onboarding") return { ok: false, error: GENERIC_ERROR };

      // Unban first: if the status update then fails, the account is still suspended
      // in the database (which refuses it) and restoring again finishes the job.
      const { error: unbanError } = await client.auth.admin.updateUserById(employeeId, { ban_duration: "none" });
      if (unbanError) {
        console.error("Lifting the ban failed", employeeId, unbanError.code ?? unbanError.status);
        return { ok: false, error: GENERIC_ERROR };
      }
      const saved = await transition({ status: previous, status_before_suspension: null });
      if (!saved.ok) {
        // Someone else changed it meanwhile: block sign-in again unless it is now open.
        const now = await loadEmployeeAccount(client, employeeId).catch(() => null);
        if (!now || (now.status !== "active" && now.status !== "onboarding")) {
          if (!(await blockSignIn(client, employeeId))) return { ok: false, error: SIGN_IN_NOT_BLOCKED };
        }
        return saved;
      }
      return { ok: true };
    }

    case "active": {
      if (current !== "onboarding") {
        return { ok: false, error: "Only accounts in onboarding can be approved." };
      }
      if (!account.onboardingSubmittedAt) {
        return { ok: false, error: "This employee hasn't submitted their onboarding yet." };
      }
      return transition({ status: "active" });
    }
  }
}
