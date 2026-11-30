import { redirect } from "next/navigation";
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

/** The signed-in user's app_users row (read under RLS), or null if absent or not allowed. */
export async function getCurrentAppUser(): Promise<CurrentAppUser | null> {
  const supabase = await createServerSupabase();
  const { data: auth } = await supabase.auth.getUser();
  const authUser = auth.user;
  if (!authUser) return null;

  const { data: row } = await supabase
    .from("app_users")
    .select("id, role, username, full_name, status, display_tz")
    .eq("id", authUser.id)
    .maybeSingle();
  if (!row) return null;

  return {
    id: row.id,
    role: row.role,
    username: row.username,
    fullName: row.full_name,
    status: row.status,
    displayTz: isSupportedTimeZone(row.display_tz) ? row.display_tz : "Asia/Dhaka",
    email: authUser.email ?? "",
  };
}

async function forbid(): Promise<never> {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  redirect("/login?reason=forbidden");
}

export async function requireAdmin(): Promise<CurrentAppUser> {
  const user = await getCurrentAppUser();
  if (!user) redirect("/login");
  if (user.role !== "admin" || user.status !== "active") return forbid();

  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (data?.currentLevel !== "aal2") redirect("/mfa");
  return user;
}

export async function requireEmployee(): Promise<CurrentAppUser> {
  const user = await getCurrentAppUser();
  if (!user) redirect("/login");
  if (user.role !== "employee" || (user.status !== "onboarding" && user.status !== "active")) {
    return forbid();
  }
  return user;
}
