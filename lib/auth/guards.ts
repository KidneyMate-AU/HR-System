import "server-only";
import { redirect } from "next/navigation";
import { guardDecision, type GuardPortal } from "@/lib/auth/guard-decision";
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

async function resolveCurrent(): Promise<Resolved> {
  const supabase = await createServerSupabase();
  const { data: auth } = await supabase.auth.getUser();
  const authUser = auth.user;
  if (!authUser) return { hasAuthUser: false, user: null };

  const { data: row } = await supabase
    .from("app_users")
    .select("id, role, username, full_name, status, display_tz")
    .eq("id", authUser.id)
    .maybeSingle();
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
}

/** The signed-in user's app_users row (read under RLS), or null if absent or not allowed. */
export async function getCurrentAppUser(): Promise<CurrentAppUser | null> {
  return (await resolveCurrent()).user;
}

async function forbid(): Promise<never> {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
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
