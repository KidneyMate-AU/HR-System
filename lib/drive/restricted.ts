import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { DriveClient } from "./client";
import { DEFAULT_DRIVE_FOLDER_ID } from "./connect";
import { DESTINATION_CODE, type Destination, type RestrictedCode } from "./finance-paths";

type Db = SupabaseClient<Database>;
export type RestrictedConfig = Partial<Record<RestrictedCode, { folderId: string; verifiedAt: string; verifiedBy: string }>>;

async function readConfig(db: Db): Promise<{ folderId?: string; restricted?: RestrictedConfig } | null> {
  const { data } = await db.from("integration_credentials").select("config").eq("provider", "google_drive").maybeSingle();
  return data ? ((data.config ?? {}) as { folderId?: string; restricted?: RestrictedConfig }) : null;
}

/** The verified restricted folder for a destination, or null (then nothing is queued). */
export async function restrictedFolderFor(db: Db, destination: Destination): Promise<string | null> {
  return (await readConfig(db))?.restricted?.[DESTINATION_CODE[destination]]?.folderId ?? null;
}

export type VerifyResult = { ok: false; error: string } | { ok: true; people: string[]; saved: boolean };

/**
 * Checks a folder is fit to hold financial records: not link-shared or domain-wide, not the work-update
 * folder, not another destination's folder. With `confirmed` (the admin ticked the box) it saves.
 */
export async function verifyRestrictedFolder(
  code: RestrictedCode,
  folderId: string,
  o: { db: Db; drive: DriveClient; adminId: string; confirmed: boolean },
): Promise<VerifyResult> {
  const cfg = await readConfig(o.db);
  if (!cfg) return { ok: false, error: "Connect Google Drive first." };
  if (folderId === (cfg.folderId || DEFAULT_DRIVE_FOLDER_ID)) return { ok: false, error: "That is the work-updates folder. Choose a separate folder." };
  const clash = Object.entries(cfg.restricted ?? {}).some(([c, v]) => c !== code && v?.folderId === folderId);
  if (clash) return { ok: false, error: "That folder is already used for another restricted destination." };
  const perms = await o.drive.listPermissions(folderId);
  if (perms.some((p) => p.type === "anyone" || p.type === "domain")) {
    return { ok: false, error: "That folder is shared with anyone with the link or a whole domain. Restrict it in Google Drive first." };
  }
  const people = perms.map((p) => p.label);
  if (!o.confirmed) return { ok: true, people, saved: false };
  const restricted = { ...(cfg.restricted ?? {}), [code]: { folderId, verifiedAt: new Date().toISOString(), verifiedBy: o.adminId } };
  const { data, error } = await o.db
    .from("integration_credentials")
    .update({ config: { ...cfg, restricted }, updated_by: o.adminId, updated_at: new Date().toISOString() })
    .eq("provider", "google_drive")
    .select("provider");
  if (error || !data?.length) return { ok: false, error: "Could not save the folder." };
  return { ok: true, people, saved: true };
}
