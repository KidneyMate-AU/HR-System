import "server-only";
import { open, seal } from "@/lib/crypto/secret-box";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { DISCORD_PURPOSES, type DiscordPurpose } from "./message";

const WEBHOOK_RE = /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const INFO = "discord-webhook";

export const isDiscordWebhookUrl = (url: string) => WEBHOOK_RE.test(url);
export const isDiscordPurpose = (p: unknown): p is DiscordPurpose => DISCORD_PURPOSES.includes(p as DiscordPurpose);

/** Which purposes have a webhook saved. The URLs themselves never leave the server. */
export async function configuredPurposes(): Promise<DiscordPurpose[]> {
  const { data } = await createAdminSupabase().from("discord_channels").select("purpose");
  return (data ?? []).map((r) => r.purpose).filter(isDiscordPurpose);
}

export async function saveWebhook(purpose: DiscordPurpose, url: string, adminId: string): Promise<boolean> {
  const { error } = await createAdminSupabase()
    .from("discord_channels")
    .upsert({ purpose, ciphertext: seal(url, INFO), updated_by: adminId, updated_at: new Date().toISOString() });
  return !error;
}

export async function clearWebhook(purpose: DiscordPurpose): Promise<boolean> {
  const { error } = await createAdminSupabase().from("discord_channels").delete().eq("purpose", purpose);
  return !error;
}

/** The decrypted webhook for a purpose, or null when none is saved (or it can't be opened). */
export async function loadWebhook(purpose: string): Promise<string | null> {
  const { data } = await createAdminSupabase().from("discord_channels").select("ciphertext").eq("purpose", purpose).maybeSingle();
  if (!data) return null;
  try {
    return open(data.ciphertext, INFO);
  } catch {
    return null;
  }
}
