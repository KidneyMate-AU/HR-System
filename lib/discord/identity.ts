export type DiscordAppUser = {
  role: string;
  status: string;
  discord_user_id: string | null;
  discord_linked_at: string | null;
};

type IdentityLike = { provider: string; id?: string; identity_data?: Record<string, unknown> | null };
export type DiscordUserLike = { id?: string; identities?: IdentityLike[] | null };

/** The Discord account id on a Supabase user, or null when no Discord identity is attached. */
export function discordIdentityId(user: DiscordUserLike | null | undefined): string | null {
  const identity = user?.identities?.find((i) => i.provider === "discord");
  if (!identity) return null;
  const fromData = identity.identity_data?.provider_id;
  const id = typeof fromData === "string" && fromData ? fromData : identity.id;
  return id || null;
}

/**
 * Discord sign-in is allowed only for an employee whose app row carries exactly this Discord id,
 * was linked on purpose (from the profile), and is active or onboarding. Everything else is refused.
 */
export function discordSignInDecision(
  user: DiscordUserLike | null | undefined,
  appUser: DiscordAppUser | null | undefined,
): "allow" | "deny" {
  const id = discordIdentityId(user);
  if (!id || !appUser) return "deny";
  if (appUser.discord_user_id !== id || !appUser.discord_linked_at) return "deny";
  if (appUser.role !== "employee") return "deny";
  return appUser.status === "active" || appUser.status === "onboarding" ? "allow" : "deny";
}

/** A same-site path (never an absolute or protocol-relative URL), else "/". */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  return next;
}

export const DISCORD_DENIED_MESSAGE =
  "That Discord account isn't linked to an active KidneyMate account. Sign in with your username, then connect Discord from your profile.";
