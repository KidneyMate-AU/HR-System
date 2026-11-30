"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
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
  if (!(await saveFolderId(folderId, admin.id))) return { ok: false, error: "Connect Google Drive first." };
  revalidatePath("/settings");
  return { ok: true };
}

export async function getPickerToken(): Promise<ActionResult & { token?: string; apiKey?: string }> {
  await requireAdmin();
  const apiKey = process.env.GOOGLE_PICKER_API_KEY;
  const token = apiKey ? await pickerAccessToken().catch(() => null) : null;
  return token && apiKey ? { ok: true, token, apiKey } : { ok: false, error: "The folder picker isn't available." };
}
