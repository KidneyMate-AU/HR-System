import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { discordIdentityId, type DiscordUserLike } from "./identity";

type Db = SupabaseClient<Database>;
export type LinkResult = { ok: true } | { ok: false; error: string };

export const LINKED_ELSEWHERE = "This Discord account is linked to someone else.";
const LINK_FAILED = "Could not connect Discord. Try again.";

/** Stores the Discord id from the signed-in user's own Discord identity. Service client only. */
export async function recordDiscordLink(
  db: Db,
  userId: string,
  user: DiscordUserLike,
): Promise<LinkResult> {
  if (user.id !== userId) return { ok: false, error: LINK_FAILED };
  const discordId = discordIdentityId(user);
  if (!discordId) return { ok: false, error: LINK_FAILED };
  const { data, error } = await db
    .from("app_users")
    .update({ discord_user_id: discordId, discord_linked_at: new Date().toISOString() })
    .eq("id", userId)
    .eq("role", "employee")
    .in("status", ["active", "onboarding"])
    .select("id");
  if (error) return { ok: false, error: error.code === "23505" ? LINKED_ELSEWHERE : LINK_FAILED };
  return data?.length ? { ok: true } : { ok: false, error: LINK_FAILED };
}

/** Clears the link; that alone ends Discord sign-in for the person. */
export async function clearDiscordLink(db: Db, userId: string): Promise<LinkResult> {
  const { error } = await db.from("app_users").update({ discord_user_id: null, discord_linked_at: null }).eq("id", userId);
  return error ? { ok: false, error: "Could not disconnect Discord. Try again." } : { ok: true };
}
