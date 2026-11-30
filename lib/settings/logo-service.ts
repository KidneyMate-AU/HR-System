import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/lib/auth/actions";
import type { Database } from "@/lib/database.types";
import { AVATAR_BUCKET, MAX_AVATAR_BYTES } from "@/lib/documents/rules";

type Db = SupabaseClient<Database>;

const GENERIC_ERROR = "Something went wrong. Please try again.";

/** Clears org_settings.logo_path, then deletes the stored object. */
export async function removeLogoWith(db: Db): Promise<ActionResult> {
  const { data: before, error: readError } = await db.from("org_settings").select("logo_path").eq("id", true).maybeSingle();
  if (readError) return { ok: false, error: GENERIC_ERROR };
  const { error } = await db.from("org_settings").update({ logo_path: null }).eq("id", true);
  if (error) {
    console.error("Could not clear the logo:", error);
    return { ok: false, error: GENERIC_ERROR };
  }
  if (before?.logo_path) {
    const { error: rmError } = await db.storage.from(AVATAR_BUCKET).remove([before.logo_path]);
    if (rmError) console.error("Could not delete the logo object:", rmError);
  }
  return { ok: true };
}

/** The logo as a data URL for PDF embedding, or null when there is none (or it is over 2 MB). */
export async function getLogoDataUrlWith(db: Db): Promise<string | null> {
  const { data: org } = await db.from("org_settings").select("logo_path").eq("id", true).maybeSingle();
  if (!org?.logo_path) return null;
  const { data, error } = await db.storage.from(AVATAR_BUCKET).download(org.logo_path);
  if (error || !data || data.size > MAX_AVATAR_BYTES) return null;
  const type = data.type === "image/jpeg" ? "image/jpeg" : "image/png";
  return `data:${type};base64,${Buffer.from(await data.arrayBuffer()).toString("base64")}`;
}
