import "server-only";
import type { EmailTemplateKey, SystemEmailKey } from "@/lib/email/templates";
import { createAdminSupabase } from "@/lib/supabase/admin";

/**
 * Creates an in-app notification and, when `email` is set, queues an email.
 * A repeated dedupeKey is a no-op for both. Never put anything confidential in `title`.
 */
export async function notifyUser(
  userId: string,
  n: {
    kind: string;
    title: string;
    link?: string;
    dedupeKey: string;
    email?: { templateKey: EmailTemplateKey | SystemEmailKey; values: Record<string, string> };
  },
): Promise<void> {
  const db = createAdminSupabase();
  // Outbox first (its dedupe is idempotent), so a retry after a failure never loses the email.
  if (n.email) {
    const { error: qErr } = await db.from("outbound_messages").insert({
      to_user: userId,
      template_key: n.email.templateKey,
      payload: n.email.values,
      dedupe_key: `${userId}:${n.dedupeKey}`,
    });
    if (qErr && qErr.code !== "23505") throw new Error(`outbox insert failed: ${qErr.code ?? "error"}`);
  }
  const { error } = await db.rpc("notify", {
    p_user: userId,
    p_kind: n.kind,
    p_title: n.title,
    p_link: n.link ?? (undefined as unknown as string),
    p_dedupe: n.dedupeKey,
  });
  if (error) throw new Error(`notify failed: ${error.code ?? "error"}`);
}
