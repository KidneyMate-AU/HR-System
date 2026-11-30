import "server-only";
import { cookies } from "next/headers";
import { apiAccessAllowed } from "@/lib/auth/api-guard-decision";
import { getCurrentAppUser, type CurrentAppUser } from "@/lib/auth/guards";
import { ADMIN_ACTIVITY_COOKIE } from "@/lib/portal";
import { createServerSupabase } from "@/lib/supabase/server";

/** The signed-in user if they may use an API route, else null (callers answer 404). */
export async function requireApiUser(): Promise<CurrentAppUser | null> {
  const user = await getCurrentAppUser();
  if (!user) return null;
  let aal: string | null = null;
  let adminSeenMs: number | null = null;
  if (user.role === "admin") {
    const { data } = await (await createServerSupabase()).auth.mfa.getAuthenticatorAssuranceLevel();
    aal = data?.currentLevel ?? null;
    const raw = (await cookies()).get(ADMIN_ACTIVITY_COOKIE)?.value;
    const n = raw ? Number(raw) : NaN;
    adminSeenMs = Number.isFinite(n) ? n : null;
  }
  const ok = apiAccessAllowed({ role: user.role, status: user.status, aal, adminSeenMs, nowMs: Date.now() });
  return ok ? user : null;
}
