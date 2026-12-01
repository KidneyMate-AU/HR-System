import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/lib/auth/actions";
import type { Database } from "@/lib/database.types";
import { renderMergeFields } from "@/lib/email/merge";
import { DEFAULT_EMAIL_TEMPLATES, EMAIL_TEMPLATE_FIELDS, type EmailTemplateKey } from "@/lib/email/templates";

type Db = SupabaseClient<Database>;

const GENERIC_ERROR = "Something went wrong. Please try again.";

/** An error message when the text uses a merge field this template doesn't offer, else null. */
export function unknownFieldError(key: EmailTemplateKey, ...texts: string[]): string | null {
  const available = EMAIL_TEMPLATE_FIELDS[key];
  const values = Object.fromEntries(available.map((f) => [f, ""]));
  for (const t of texts) {
    const { unknownFields } = renderMergeFields(t, values, (s) => s);
    if (unknownFields.length > 0) {
      return `Unknown field {{${unknownFields[0]}}}. Available: ${available.map((f) => `{{${f}}}`).join(", ")}`;
    }
  }
  return null;
}

/** The field each template must carry in its body, or the email is useless to its reader. */
const REQUIRED_LINK_FIELD: Record<EmailTemplateKey, string> = {
  account_activation: "activation_link",
  password_reset: "reset_link",
  offer_letter_issued: "offer_link",
  agreement_issued: "agreement_link",
};

export async function updateEmailTemplateWith(
  db: Db,
  key: EmailTemplateKey,
  subject: string,
  bodyMd: string,
): Promise<ActionResult> {
  if (!Object.hasOwn(EMAIL_TEMPLATE_FIELDS, key)) return { ok: false, error: GENERIC_ERROR };
  const s = subject.trim();
  if (s.length < 1 || s.length > 200) return { ok: false, error: "Subject must be 1 to 200 characters." };
  if (bodyMd.trim().length < 1 || bodyMd.length > 10000) {
    return { ok: false, error: "Body must be 1 to 10,000 characters." };
  }
  const unknown = unknownFieldError(key, s, bodyMd);
  if (unknown) return { ok: false, error: unknown };
  const required = REQUIRED_LINK_FIELD[key];
  if (!new RegExp(`\\{\\{\\s*${required}\\s*\\}\\}`).test(bodyMd)) {
    return { ok: false, error: `This template must include {{${required}}}.` };
  }

  const { data, error } = await db
    .from("email_templates")
    .update({ subject: s, body_md: bodyMd })
    .eq("key", key)
    .select("key");
  if (error) {
    console.error("Could not update the email template:", error);
    return { ok: false, error: GENERIC_ERROR };
  }
  if (!data?.length) return { ok: false, error: "That template no longer exists." };
  return { ok: true };
}

export async function resetEmailTemplateWith(db: Db, key: EmailTemplateKey): Promise<ActionResult> {
  const def = DEFAULT_EMAIL_TEMPLATES[key];
  if (!def) return { ok: false, error: GENERIC_ERROR };
  return updateEmailTemplateWith(db, key, def.subject, def.body_md);
}
