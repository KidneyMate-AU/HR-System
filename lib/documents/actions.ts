"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { getCurrentAppUser, requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { createAdminSupabase } from "@/lib/supabase/admin";
import {
  finalizeUpload,
  GENERIC_ERROR,
  prepareUpload,
  setVisibility,
  type Actor,
  type PrepareResult,
} from "./service";

type Prepared = ActionResult & { uploadUrl?: string; token?: string; path?: string; pendingId?: string };

const uuid = z.uuid();
const fileFields = {
  employeeId: z.uuid(),
  mimeType: z.string().max(200),
  sizeBytes: z.number().int().nonnegative(),
  fileName: z.string().min(1).max(255),
};
const documentSchema = z.object({
  ...fileFields,
  documentId: z.uuid().optional(),
  type: z.enum(["resume", "offer_letter", "employment_agreement", "contractor_agreement", "nda", "identification", "other"]),
  title: z.string().max(120),
});
const avatarSchema = z.object(fileFields);

/** The signed-in user, passed through the guard for their portal (MFA included for admins). */
async function currentActor(): Promise<Actor | null> {
  const user = await getCurrentAppUser();
  if (!user) return null;
  const guarded = user.role === "admin" ? await requireAdmin() : await requireEmployee();
  return { id: guarded.id, role: guarded.role, status: guarded.status };
}

function toPrepared(res: PrepareResult): Prepared {
  return res;
}

export async function prepareDocumentUpload(input: {
  employeeId: string;
  documentId?: string;
  type: z.infer<typeof documentSchema>["type"];
  title: string;
  mimeType: string;
  sizeBytes: number;
  fileName: string;
}): Promise<Prepared> {
  const actor = await currentActor();
  const parsed = documentSchema.safeParse(input);
  if (!actor || !parsed.success) return { ok: false, error: GENERIC_ERROR };
  return toPrepared(await prepareUpload(createAdminSupabase(), actor, { kind: "document", ...parsed.data }));
}

export async function prepareAvatarUpload(input: {
  employeeId: string;
  mimeType: string;
  sizeBytes: number;
  fileName: string;
}): Promise<Prepared> {
  const actor = await currentActor();
  const parsed = avatarSchema.safeParse(input);
  if (!actor || !parsed.success) return { ok: false, error: GENERIC_ERROR };
  return toPrepared(await prepareUpload(createAdminSupabase(), actor, { kind: "avatar", ...parsed.data }));
}

export async function finalizeDocumentUpload(
  pendingId: string,
): Promise<ActionResult & { documentId?: string; versionId?: string }> {
  const actor = await currentActor();
  if (!actor || typeof pendingId !== "string" || pendingId.length > 4096) return { ok: false, error: GENERIC_ERROR };
  const res = await finalizeUpload(createAdminSupabase(), actor, pendingId);
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

export async function setDocumentVisibility(documentId: string, visible: boolean): Promise<ActionResult> {
  await requireAdmin();
  if (!uuid.safeParse(documentId).success || typeof visible !== "boolean") return { ok: false, error: GENERIC_ERROR };
  const res = await setVisibility(createAdminSupabase(), documentId, visible);
  if (res.ok) revalidatePath("/", "layout");
  return res;
}
