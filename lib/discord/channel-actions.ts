"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { isDiscordPurpose, isDiscordWebhookUrl, clearWebhook, loadWebhook, saveWebhook } from "@/lib/discord/webhooks";
import { postToWebhook } from "@/lib/discord/send";

const BAD_PURPOSE: ActionResult = { ok: false, error: "Unknown channel." };

export async function saveDiscordWebhook(purpose: string, url: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!isDiscordPurpose(purpose)) return BAD_PURPOSE;
  const trimmed = String(url ?? "").trim();
  if (!isDiscordWebhookUrl(trimmed)) return { ok: false, error: "Enter a Discord webhook URL (https://discord.com/api/webhooks/…)." };
  if (!(await saveWebhook(purpose, trimmed, admin.id))) return { ok: false, error: "Could not save the webhook." };
  revalidatePath("/settings");
  return { ok: true };
}

export async function clearDiscordWebhook(purpose: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isDiscordPurpose(purpose)) return BAD_PURPOSE;
  if (!(await clearWebhook(purpose))) return { ok: false, error: "Could not clear the webhook." };
  revalidatePath("/settings");
  return { ok: true };
}

export async function sendDiscordTest(purpose: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isDiscordPurpose(purpose)) return BAD_PURPOSE;
  const url = await loadWebhook(purpose);
  if (!url) return { ok: false, error: "No webhook saved for this channel." };
  const res = await postToWebhook(url, { content: "KidneyMate test message", allowed_mentions: { users: [] } });
  return res.ok ? { ok: true } : { ok: false, error: "Discord did not accept the test message. Check the webhook URL." };
}
