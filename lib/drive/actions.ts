"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { verifyRestrictedFolder } from "./restricted";
import { syncDocumentVersion } from "./sync";
import { getDriveContext, pickerAccessToken, saveFolderId, testConnection } from "./connect";

export async function testDriveConnection(): Promise<ActionResult & { publicShare?: boolean }> {
  await requireAdmin();
  try {
    const ctx = await getDriveContext();
    if (!ctx) return { ok: false, error: "Google Drive isn't connected." };
    return { ok: true, ...(await testConnection(ctx)) };
  } catch {
    return { ok: false, error: "Drive rejected the test. Reconnect Google Drive and check the folder." };
  }
}

export async function saveDriveFolder(folderId: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!z.string().regex(/^[\w-]{10,100}$/).safeParse(folderId).success) return { ok: false, error: "That isn't a folder id." };
  if (!(await saveFolderId(folderId, admin.id))) return { ok: false, error: "Connect Google Drive first, and choose a folder that is not a restricted finance folder." };
  revalidatePath("/settings");
  return { ok: true };
}

export async function getPickerToken(): Promise<ActionResult & { token?: string; apiKey?: string; appId?: string }> {
  await requireAdmin();
  const apiKey = process.env.GOOGLE_PICKER_API_KEY;
  // The Cloud project number prefixes the OAuth client id; the Picker needs it to grant drive.file access.
  const appId = process.env.GOOGLE_CLIENT_ID?.split("-")[0];
  const token = apiKey && appId ? await pickerAccessToken().catch(() => null) : null;
  return token && apiKey && appId ? { ok: true, token, apiKey, appId } : { ok: false, error: "The folder picker isn't available." };
}

const RestrictedInput = z.object({ code: z.enum(["01", "03", "05"]), folderId: z.string().regex(/^[\w-]{10,100}$/), confirmed: z.boolean() });

/** Step 1 (confirmed=false) lists who can see the folder; step 2 saves it once the admin has ticked the box. */
export async function verifyRestrictedFolderAction(input: z.infer<typeof RestrictedInput>): Promise<ActionResult & { people?: string[]; saved?: boolean }> {
  const admin = await requireAdmin();
  const p = RestrictedInput.safeParse(input);
  if (!p.success) return { ok: false, error: "That isn't a folder id." };
  try {
    const ctx = await getDriveContext();
    if (!ctx) return { ok: false, error: "Google Drive isn't connected." };
    const r = await verifyRestrictedFolder(p.data.code, p.data.folderId, { db: createAdminSupabase(), drive: ctx.drive, adminId: admin.id, confirmed: p.data.confirmed });
    if (!r.ok) return r;
    if (r.saved) revalidatePath("/settings");
    return { ok: true, people: r.people, saved: r.saved };
  } catch {
    return { ok: false, error: "Drive rejected the check. Choose the folder with the picker, then try again." };
  }
}

/** Manual retry for a failed document archive (the finance equivalent of retryDriveSync). */
export async function retryDocumentDriveSync(documentVersionId: string): Promise<ActionResult> {
  await requireAdmin();
  if (!z.uuid().safeParse(documentVersionId).success) return { ok: false, error: "Something went wrong. Please try again." };
  const db = createAdminSupabase();
  const { data } = await db
    .from("drive_sync_jobs")
    .update({ status: "queued", attempts: 0, next_attempt_at: new Date().toISOString(), last_error_code: null, claimed_until: null })
    .eq("document_version_id", documentVersionId)
    .select("id, document_version_id, destination, meta")
    .maybeSingle();
  if (!data) return { ok: false, error: "That document isn't queued for Drive." };
  const r = await syncDocumentVersion({ ...data, document_version_id: documentVersionId, destination: data.destination! });
  return r === "synced" ? { ok: true } : { ok: false, error: r === "not_configured" ? "Google Drive isn't connected." : "Drive sync failed again. It will keep retrying." };
}
