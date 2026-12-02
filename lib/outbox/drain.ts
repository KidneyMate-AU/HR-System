import "server-only";
import {
  renderEmail,
  EMAIL_TEMPLATE_FIELDS,
  SYSTEM_EMAILS,
  type EmailTemplateKey,
} from "@/lib/email/templates";
import { isEmailConfigured, sendEmail } from "@/lib/email/send";
import { discordMessage } from "@/lib/discord/message";
import { postToWebhook } from "@/lib/discord/send";
import { loadWebhook } from "@/lib/discord/webhooks";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { backoffMs, MAX_ATTEMPTS } from "./backoff";

const CLAIM_MS = 5 * 60_000;

const origin = (key: "NEXT_PUBLIC_STAFF_ORIGIN" | "NEXT_PUBLIC_ADMIN_ORIGIN") =>
  (process.env[key] ?? "").replace(/\/+$/, "");

/** Sends due queued emails and Discord messages. Never logs payloads, addresses or webhooks; only error codes are stored. */
export async function drainOutbox(
  limit = 20,
): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  const emailOn = isEmailConfigured();
  const db = createAdminSupabase();
  // Email rows stay queued until email is set up; they must not crowd Discord rows out of the batch.
  let query = db
    .from("outbound_messages")
    .select(
      "id, channel, to_user, template_key, payload, attempts, next_attempt_at",
    )
    .eq("status", "queued")
    .lte("next_attempt_at", new Date().toISOString());
  if (!emailOn) query = query.eq("channel", "discord");
  const { data: rows, error } = await query
    .order("next_attempt_at")
    .limit(limit);
  if (error || !rows) return out;

  for (const row of rows) {
    // Claim by moving next_attempt_at, so an overlapping run skips this row.
    const { data: claimed } = await db
      .from("outbound_messages")
      .update({
        next_attempt_at: new Date(Date.now() + CLAIM_MS).toISOString(),
      })
      .eq("id", row.id)
      .eq("status", "queued")
      .eq("next_attempt_at", row.next_attempt_at)
      .select("id");
    if (!claimed?.length) continue;

    let code: string | null = null;
    let permanent = false;
    try {
      if (row.channel === "discord") {
        const r = await sendDiscord(db, row);
        if (!r.ok) {
          code = r.code;
          permanent = !r.retry;
        }
      } else {
        if (
          !(row.template_key in EMAIL_TEMPLATE_FIELDS) &&
          !(row.template_key in SYSTEM_EMAILS)
        )
          throw Object.assign(new Error(), { code: "unknown_template" });
        const { data: u } = await db.auth.admin.getUserById(row.to_user);
        const to = u.user?.email;
        if (!to) throw Object.assign(new Error(), { code: "no_address" });
        const values = (row.payload ?? {}) as Record<string, string>;
        const mail = await renderEmail(
          row.template_key as EmailTemplateKey,
          values,
        );
        const res = await sendEmail({ to, ...mail });
        if (!res.sent) code = res.reason;
      }
    } catch (e) {
      code = (e as { code?: string }).code ?? "error";
    }

    const attempts = row.attempts + 1;
    if (!code) {
      await db
        .from("outbound_messages")
        .update({ status: "sent", attempts, last_error_code: null })
        .eq("id", row.id);
      out.sent++;
    } else if (permanent || attempts >= MAX_ATTEMPTS) {
      await db
        .from("outbound_messages")
        .update({ status: "failed", attempts, last_error_code: code })
        .eq("id", row.id);
      out.failed++;
    } else {
      await db
        .from("outbound_messages")
        .update({
          attempts,
          last_error_code: code,
          next_attempt_at: new Date(
            Date.now() + backoffMs(attempts),
          ).toISOString(),
        })
        .eq("id", row.id);
    }
  }
  return out;
}

type Row = { to_user: string; template_key: string; payload: unknown };

async function sendDiscord(
  db: ReturnType<typeof createAdminSupabase>,
  row: Row,
) {
  const url = await loadWebhook(row.template_key);
  if (!url) return { ok: false as const, retry: false, code: "not_configured" };
  const { data: person } = await db
    .from("app_users")
    .select("role, discord_user_id, discord_linked_at")
    .eq("id", row.to_user)
    .maybeSingle();
  const p = (row.payload ?? {}) as { kind?: string; link?: string | null };
  const path =
    typeof p.link === "string" && /^\/[\w\-/.?=&]*$/.test(p.link)
      ? p.link
      : "/";
  const base = origin(
    person?.role === "admin"
      ? "NEXT_PUBLIC_ADMIN_ORIGIN"
      : "NEXT_PUBLIC_STAFF_ORIGIN",
  );
  const message = discordMessage(
    p.kind ?? "",
    person?.discord_linked_at ? person.discord_user_id : null,
    `${base}${path}`,
  );
  if (!message)
    return { ok: false as const, retry: false, code: "unknown_kind" };
  return postToWebhook(url, message);
}
