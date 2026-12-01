import "server-only";
import { renderEmail, EMAIL_TEMPLATE_FIELDS, SYSTEM_EMAILS, type EmailTemplateKey } from "@/lib/email/templates";
import { isEmailConfigured, sendEmail } from "@/lib/email/send";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { backoffMs, MAX_ATTEMPTS } from "./backoff";

const CLAIM_MS = 5 * 60_000;

/** Sends due queued emails. Never logs payloads or addresses; only error codes are stored. */
export async function drainOutbox(limit = 20): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  if (!isEmailConfigured()) return out; // leave rows queued until email is set up
  const db = createAdminSupabase();
  const { data: rows, error } = await db
    .from("outbound_messages")
    .select("id, to_user, template_key, payload, attempts, next_attempt_at")
    .eq("status", "queued")
    .lte("next_attempt_at", new Date().toISOString())
    .order("next_attempt_at")
    .limit(limit);
  if (error || !rows) return out;

  for (const row of rows) {
    // Claim by moving next_attempt_at, so an overlapping run skips this row.
    const { data: claimed } = await db
      .from("outbound_messages")
      .update({ next_attempt_at: new Date(Date.now() + CLAIM_MS).toISOString() })
      .eq("id", row.id)
      .eq("status", "queued")
      .eq("next_attempt_at", row.next_attempt_at)
      .select("id");
    if (!claimed?.length) continue;

    let code: string | null = null;
    try {
      if (!(row.template_key in EMAIL_TEMPLATE_FIELDS) && !(row.template_key in SYSTEM_EMAILS)) throw Object.assign(new Error(), { code: "unknown_template" });
      const { data: u } = await db.auth.admin.getUserById(row.to_user);
      const to = u.user?.email;
      if (!to) throw Object.assign(new Error(), { code: "no_address" });
      const values = (row.payload ?? {}) as Record<string, string>;
      const mail = await renderEmail(row.template_key as EmailTemplateKey, values);
      const res = await sendEmail({ to, ...mail });
      if (!res.sent) code = res.reason;
    } catch (e) {
      code = (e as { code?: string }).code ?? "error";
    }

    const attempts = row.attempts + 1;
    if (!code) {
      await db.from("outbound_messages").update({ status: "sent", attempts, last_error_code: null }).eq("id", row.id);
      out.sent++;
    } else if (attempts >= MAX_ATTEMPTS) {
      await db.from("outbound_messages").update({ status: "failed", attempts, last_error_code: code }).eq("id", row.id);
      out.failed++;
    } else {
      await db
        .from("outbound_messages")
        .update({
          attempts,
          last_error_code: code,
          next_attempt_at: new Date(Date.now() + backoffMs(attempts)).toISOString(),
        })
        .eq("id", row.id);
    }
  }
  return out;
}
