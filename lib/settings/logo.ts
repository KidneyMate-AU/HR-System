import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { getLogoDataUrlWith } from "./logo-service";

/** The organisation logo as a data URL for PDF embedding (at most 2 MB), or null when none is set. */
export async function getLogoDataUrl(): Promise<string | null> {
  try {
    return await getLogoDataUrlWith(createAdminSupabase());
  } catch {
    return null;
  }
}
