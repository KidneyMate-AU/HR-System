import { NextResponse, type NextRequest } from "next/server";
import { discordIdentityId, discordSignInDecision, safeNextPath } from "@/lib/discord/identity";
import { LINKED_ELSEWHERE, recordDiscordLink } from "@/lib/discord/link-service";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

const origin = () => (process.env.NEXT_PUBLIC_STAFF_ORIGIN ?? "").replace(/\/+$/, "");
const go = (path: string) => NextResponse.redirect(`${origin()}${path}`);

/** OAuth return for Discord. This route is the gate: nothing here ever creates an account. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const linking = params.get("flow") === "link";
  const failPath = linking ? "/profile?notice=discord-failed" : "/login?error=discord";
  if (!code) return go(failPath);

  const supabase = await createServerSupabase();
  // A link must start from a session that already existed; capture it before the exchange.
  const before = linking ? (await supabase.auth.getUser()).data.user : null;
  if (linking && !before) return go("/login");

  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  const { data } = exchangeError ? { data: { user: null } } : await supabase.auth.getUser();
  const user = data.user;
  if (!user) return go(failPath);

  if (linking) {
    if (!before || user.id !== before.id || !discordIdentityId(user)) return go(failPath);
    const res = await recordDiscordLink(createAdminSupabase(), user.id, user);
    if (res.ok) return go("/profile?notice=discord-linked");
    return go(res.error === LINKED_ELSEWHERE ? "/profile?notice=discord-taken" : failPath);
  }

  const { data: appUser } = await createAdminSupabase()
    .from("app_users")
    .select("role, status, discord_user_id, discord_linked_at")
    .eq("id", user.id)
    .maybeSingle();
  if (discordSignInDecision(user, appUser) === "deny") {
    await supabase.auth.signOut({ scope: "local" });
    return go("/login?error=discord");
  }
  return go(safeNextPath(params.get("next")));
}
