"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { prepareUpload, type PrepareResult } from "@/lib/documents/service";
import { renderEmail, type EmailTemplateKey } from "@/lib/email/templates";
import { isEmailConfigured, sendEmail } from "@/lib/email/send";
import { removeLogoWith } from "@/lib/settings/logo-service";
import { resetEmailTemplateWith, updateEmailTemplateWith } from "@/lib/settings/template-service";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

const GENERIC_ERROR = "Something went wrong. Please try again.";
const NOT_CONFIGURED = "Email isn't configured. Set RESEND_API_KEY and RESEND_FROM.";

const keySchema = z.enum(["account_activation", "password_reset", "offer_letter_issued", "agreement_issued"]);

export async function updateEmailTemplate(key: EmailTemplateKey, subject: string, bodyMd: string): Promise<ActionResult> {
  await requireAdmin();
  const k = keySchema.safeParse(key);
  if (!k.success || typeof subject !== "string" || typeof bodyMd !== "string") return { ok: false, error: GENERIC_ERROR };
  const res = await updateEmailTemplateWith(await createServerSupabase(), k.data, subject, bodyMd);
  if (res.ok) revalidatePath("/settings");
  return res;
}

export async function resetEmailTemplate(key: EmailTemplateKey): Promise<ActionResult> {
  await requireAdmin();
  const k = keySchema.safeParse(key);
  if (!k.success) return { ok: false, error: GENERIC_ERROR };
  const res = await resetEmailTemplateWith(await createServerSupabase(), k.data);
  if (res.ok) revalidatePath("/settings");
  return res;
}

/** Sends the activation email, with sample values, to the signed-in admin. */
export async function sendTestEmail(): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!isEmailConfigured()) return { ok: false, error: NOT_CONFIGURED };
  const { data: org } = await createAdminSupabase().from("org_settings").select("org_name").maybeSingle();
  const mail = await renderEmail("account_activation", {
    employee_name: admin.fullName,
    org_name: org?.org_name ?? "KidneyMate",
    activation_link: "https://example.com/activate?token=sample",
    expires_in: "72 hours",
  });
  const res = await sendEmail({ to: admin.email, ...mail });
  if (res.sent) return { ok: true };
  if (res.reason === "not_configured") return { ok: false, error: NOT_CONFIGURED };
  return { ok: false, error: "The test email couldn't be sent. Check your Resend settings and try again." };
}

const logoSchema = z.object({
  mimeType: z.string().max(200),
  sizeBytes: z.number().int().nonnegative(),
  fileName: z.string().min(1).max(255),
});

/** Starts a logo upload; finish it with `finalizeDocumentUpload(pendingId)` from the documents actions. */
export async function prepareLogoUpload(input: {
  mimeType: string;
  sizeBytes: number;
  fileName: string;
}): Promise<PrepareResult> {
  const admin = await requireAdmin();
  const parsed = logoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: GENERIC_ERROR };
  return prepareUpload(createAdminSupabase(), { id: admin.id, role: admin.role, status: admin.status }, { kind: "logo", ...parsed.data });
}

export async function removeLogo(): Promise<ActionResult> {
  await requireAdmin();
  const res = await removeLogoWith(createAdminSupabase());
  if (res.ok) revalidatePath("/", "layout");
  return res;
}
