"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { clearDiscordLink } from "@/lib/discord/link-service";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

const callback = (query: string) =>
  `${(process.env.NEXT_PUBLIC_STAFF_ORIGIN ?? "").replace(/\/+$/, "")}/auth/callback${query}`;

/** Starts "Sign in with Discord". The callback refuses anyone who isn't linked. */
export async function signInWithDiscord(): Promise<ActionResult> {
  if (process.env.NEXT_PUBLIC_DISCORD_LOGIN_ENABLED !== "true") return { ok: true, redirectTo: "/login?error=discord" };
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "discord",
    options: { redirectTo: callback(""), skipBrowserRedirect: true, scopes: "identify" },
  });
  if (error || !data.url) return { ok: true, redirectTo: "/login?error=discord" };
  return { ok: true, redirectTo: data.url };
}

/** Starts linking Discord to the signed-in employee's account. */
export async function startDiscordLink(): Promise<ActionResult> {
  await requireEmployee();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.linkIdentity({
    provider: "discord",
    options: { redirectTo: callback("?flow=link"), skipBrowserRedirect: true, scopes: "identify" },
  });
  if (error || !data.url) return { ok: true, redirectTo: "/profile?notice=discord-failed" };
  return { ok: true, redirectTo: data.url };
}

/** Removes the employee's own Discord identity and link. */
export async function disconnectDiscord(): Promise<ActionResult> {
  const me = await requireEmployee();
  const supabase = await createServerSupabase();
  const { data: ids } = await supabase.auth.getUserIdentities();
  const identity = ids?.identities.find((i) => i.provider === "discord");
  if (identity) {
    const { error } = await supabase.auth.unlinkIdentity(identity);
    if (error) return { ok: false, error: "Could not disconnect Discord. Try again." };
  }
  const res = await clearDiscordLink(createAdminSupabase(), me.id);
  revalidatePath("/profile");
  return res.ok ? { ok: true } : res;
}

/** Admin: drops the link (aal2, audited). That alone blocks Discord sign-in. */
export async function removeDiscordLink(employeeId: string): Promise<ActionResult> {
  await requireAdmin();
  if (!z.uuid().safeParse(employeeId).success) return { ok: false, error: "Could not remove the Discord link." };
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("app_users")
    .update({ discord_user_id: null, discord_linked_at: null })
    .eq("id", employeeId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "Could not remove the Discord link." };
  revalidatePath("/admin", "layout");
  return { ok: true };
}
