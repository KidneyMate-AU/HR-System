import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { guardDecision, type GuardPortal } from "@/lib/auth/guard-decision";
import { isAuthServiceError } from "@/lib/auth/messages";
import { isSupportedTimeZone, type SupportedTimeZone } from "@/lib/time/zones";
import { createServerSupabase } from "@/lib/supabase/server";

export type AccountStatus = "invited" | "onboarding" | "active" | "suspended" | "archived";

export type CurrentAppUser = {
  id: string;
  role: "admin" | "employee";
  username: string;
  fullName: string;
  status: AccountStatus;
  displayTz: SupportedTimeZone;
  email: string;
};

type Resolved = { hasAuthUser: boolean; user: CurrentAppUser | null };

/**
 * One lookup per request: the layout and the page both guard, and share this result.
 * A failed query throws (rendering the error boundary) rather than counting as a hidden
 * row, which would sign the user out everywhere over a transient database error.
 */
const resolveCurrent = cache(async (): Promise<Resolved> => {
  const supabase = await createServerSupabase();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError && isAuthServiceError(authError)) {
    throw new Error(`Could not reach Supabase Auth: ${authError.message}`);
  }
  const authUser = auth.user;
  if (!authUser) return { hasAuthUser: false, user: null };

  const { data: row, error } = await supabase
    .from("app_users")
    .select("id, role, username, full_name, status, display_tz")
    .eq("id", authUser.id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the current user: ${error.message}`);
  if (!row) return { hasAuthUser: true, user: null };

  return {
    hasAuthUser: true,
    user: {
      id: row.id,
      role: row.role,
      username: row.username,
      fullName: row.full_name,
      status: row.status,
      displayTz: isSupportedTimeZone(row.display_tz) ? row.display_tz : "Asia/Dhaka",
      email: authUser.email ?? "",
    },
  };
});

/** The signed-in user's app_users row (read under RLS), or null if absent or not allowed. */
export async function getCurrentAppUser(): Promise<CurrentAppUser | null> {
  return (await resolveCurrent()).user;
}

/**
 * The row is hidden (suspended, archived) or missing: end every session for this user.
 * Global scope revokes the refresh tokens server-side; if that call fails, still clear
 * this device locally.
 */
async function forbid(): Promise<never> {
  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signOut({ scope: "global" });
  if (error) await supabase.auth.signOut({ scope: "local" });
  redirect("/login?reason=forbidden");
}

async function guard(portal: GuardPortal): Promise<CurrentAppUser> {
  const { hasAuthUser, user } = await resolveCurrent();
  let aal: string | null = null;
  if (portal === "admin" && user) {
    const supabase = await createServerSupabase();
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    aal = data?.currentLevel ?? null;
  }
  const decision = guardDecision({ hasAuthUser, row: user, portal, aal });
  if (decision.kind === "login") redirect("/login");
  if (decision.kind === "forbidden") return forbid();
  if (decision.kind === "mfa") redirect("/mfa");
  return user as CurrentAppUser;
}

export async function requireAdmin(): Promise<CurrentAppUser> {
  return guard("admin");
}

export async function requireEmployee(): Promise<CurrentAppUser> {
  return guard("employee");
}
