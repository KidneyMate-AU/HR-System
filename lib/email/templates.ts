import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { escapeHtml, renderMergeFields, type MergeValues } from "./merge";

export type EmailTemplateKey = "account_activation" | "password_reset" | "offer_letter_issued" | "agreement_issued";

/** Fixed-wording emails that admins don't edit (no row in email_templates). Nothing confidential goes in them. */
export type SystemEmailKey = "compliance_item_requested" | "invoice_submitted" | "invoice_update" | "payment_recorded";
export const SYSTEM_EMAILS: Record<SystemEmailKey, { subject: string; body_md: string }> = {
  compliance_item_requested: {
    subject: "{{org_name}}: an item on your profile needs your attention",
    body_md: "Hi {{employee_name}},\n\nPlease open your profile in the staff portal to see what is needed:\n\n{{profile_link}}",
  },
  // Invoice emails never carry amounts; the portal shows them.
  invoice_submitted: {
    subject: "{{org_name}}: a service invoice was submitted",
    body_md: "A contractor submitted a service invoice for review:\n\n{{invoice_link}}",
  },
  invoice_update: {
    subject: "{{org_name}}: an update on your service invoice",
    body_md: "Hi {{employee_name}},\n\nThere is an update on your service invoice. Open Payments in the staff portal to see it:\n\n{{invoice_link}}",
  },
  payment_recorded: {
    subject: "{{org_name}}: a payment was recorded for you",
    body_md: "A payment was recorded against your service invoice. Open Payments in the staff portal to see the confirmation and confirm receipt:\n\n{{invoice_link}}",
  },
};

export const EMAIL_TEMPLATE_FIELDS: Record<EmailTemplateKey, string[]> = {
  account_activation: ["employee_name", "username", "org_name", "activation_link", "expires_in"],
  password_reset: ["employee_name", "username", "org_name", "reset_link", "expires_in"],
  offer_letter_issued: ["employee_name", "org_name", "job_title", "offer_link"],
  agreement_issued: ["employee_name", "org_name", "title", "agreement_link"],
};

export const DEFAULT_EMAIL_TEMPLATES: Record<EmailTemplateKey, { subject: string; body_md: string }> = {
  account_activation: {
    subject: "Activate your {{org_name}} account",
    body_md:
      "Hi {{employee_name}},\n\nYour {{org_name}} staff account is ready. Your username is: {{username}}\n\nActivate it within {{expires_in}}. You'll confirm your username and choose a password:\n\n{{activation_link}}\n\nIf you weren't expecting this, you can ignore this email.",
  },
  password_reset: {
    subject: "Reset your {{org_name}} password",
    body_md:
      "Hi {{employee_name}},\n\nYour administrator has issued a password reset. Set a new password within {{expires_in}}:\n\n{{reset_link}}",
  },
  agreement_issued: {
    subject: "Your agreement from {{org_name}}",
    body_md:
      "Hi {{employee_name}},\n\nYour agreement \"{{title}}\" is attached and ready to review in the staff portal:\n\n{{agreement_link}}",
  },
  offer_letter_issued: {
    subject: "Your offer from {{org_name}}",
    body_md:
      "Hi {{employee_name}},\n\nYour offer for the {{job_title}} position is attached and available in the staff portal:\n\n{{offer_link}}",
  },
};

async function loadTemplate(key: EmailTemplateKey | SystemEmailKey): Promise<{ subject: string; body_md: string }> {
  if (key in SYSTEM_EMAILS) return SYSTEM_EMAILS[key as SystemEmailKey];
  try {
    const { data, error } = await createAdminSupabase()
      .from("email_templates")
      .select("subject, body_md")
      .eq("key", key)
      .maybeSingle();
    if (!error && data && typeof data.subject === "string" && typeof data.body_md === "string") {
      return { subject: data.subject, body_md: data.body_md };
    }
  } catch {
    // Missing table/row or no DB: fall back to the built-in default.
  }
  return DEFAULT_EMAIL_TEMPLATES[key as EmailTemplateKey];
}

/** Input is already HTML-escaped; wrap bare URLs in anchors. */
function linkify(escaped: string, accent = "#0F6E7A"): string {
  return escaped.replace(/https?:\/\/[^\s<]+/g, (match) => {
    let url = match;
    let tail = "";
    for (;;) {
      const entity = ["&gt;", "&quot;", "&#39;"].find((e) => url.endsWith(e));
      if (entity) {
        url = url.slice(0, -entity.length);
        tail = entity + tail;
      } else if (!url.endsWith("&amp;") && /[.,);:!?]$/.test(url)) {
        tail = url.slice(-1) + tail;
        url = url.slice(0, -1);
      } else break;
    }
    return `<a href="${url}" style="color:${accent}">${url}</a>${tail}`;
  });
}

export async function renderEmail(
  key: EmailTemplateKey | SystemEmailKey,
  values: MergeValues,
): Promise<{ subject: string; html: string; text: string }> {
  const tpl = await loadTemplate(key);
  const raw = (s: string) => s;
  const subject = renderMergeFields(tpl.subject, values, raw).text.replace(/[\r\n]+/g, " ");
  const text = renderMergeFields(tpl.body_md, values, raw).text;
  const htmlBody = renderMergeFields(escapeHtml(tpl.body_md), values, escapeHtml).text;

  const brand = await loadBrand(values.org_name ?? "");
  const p = 'style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#1f2933"';
  const paragraphs = htmlBody
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) =>
      // A paragraph that is only a link becomes a button, with the plain link under it for clients that strip styles.
      /^https?:\/\/\S+$/.test(s)
        ? `<p style="margin:8px 0 24px"><a href="${s}" style="display:inline-block;background:${brand.accent};color:#ffffff;padding:12px 22px;border-radius:6px;text-decoration:none;font-weight:bold;font-size:15px">${BUTTON_LABEL[key] ?? "Open KidneyMate"}</a></p><p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#6b7280">Or copy this link: ${linkify(s, brand.accent)}</p>`
        : `<p ${p}>${linkify(s, brand.accent).replace(/\n/g, "<br>")}</p>`,
    )
    .join("");
  const header = brand.logoUrl
    ? `<img src="${brand.logoUrl}" alt="${brand.name}" height="40" style="height:40px;max-width:200px;display:block;border:0">`
    : `<div style="font-size:20px;font-weight:bold;color:${brand.accent}">${brand.name}</div>`;
  const footer = brand.footer.map((l) => `<div>${l}</div>`).join("");
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif"><div style="max-width:560px;margin:0 auto"><div style="background:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e5e7eb"><div style="height:4px;background:${brand.accent}"></div><div style="padding:24px 28px 8px">${header}</div><div style="padding:16px 28px 12px">${paragraphs}</div></div><div style="padding:16px 28px;font-size:12px;line-height:1.5;color:#6b7280;text-align:center">${footer}</div></div></body></html>`;
  return { subject, html, text };
}

const BUTTON_LABEL: Partial<Record<EmailTemplateKey | SystemEmailKey, string>> = {
  account_activation: "Activate account",
  password_reset: "Set a new password",
  offer_letter_issued: "View offer",
  agreement_issued: "View agreement",
};

type Brand = { name: string; accent: string; logoUrl: string | null; footer: string[] };

/** Organisation branding for emails, already HTML-escaped. Falls back to plain defaults if settings can't be read. */
async function loadBrand(fallbackName: string): Promise<Brand> {
  const plain: Brand = { name: escapeHtml(fallbackName), accent: "#0F6E7A", logoUrl: null, footer: [escapeHtml(fallbackName)] };
  try {
    const { data } = await createAdminSupabase()
      .from("org_settings")
      .select("org_name, legal_name, brand_accent, logo_path, updated_at, company_address, website, company_email")
      .eq("id", true)
      .maybeSingle();
    if (!data) return plain;
    const name = escapeHtml(data.org_name ?? fallbackName);
    const origin = (process.env.NEXT_PUBLIC_STAFF_ORIGIN ?? "").replace(/\/+$/, "");
    const contact = [data.website, data.company_email].filter((v): v is string => !!v).map(escapeHtml).join(" · ");
    return {
      name,
      accent: /^#[0-9A-Fa-f]{6}$/.test(data.brand_accent ?? "") ? data.brand_accent! : plain.accent,
      logoUrl: data.logo_path && origin ? `${origin}/api/brand-logo?v=${encodeURIComponent(data.updated_at ?? "")}` : null,
      footer: [escapeHtml(data.legal_name ?? data.org_name ?? fallbackName), escapeHtml(data.company_address ?? ""), contact].filter(Boolean),
    };
  } catch {
    return plain;
  }
}
