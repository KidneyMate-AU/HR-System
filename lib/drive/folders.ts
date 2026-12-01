import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { DriveClient } from "./client";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const clean = (s: string) => s.replace(/[\\/]+/g, "-").trim() || "Unknown";

/** `Work Updates/2026/December/Development/John Smith - EMP001/2026-12-01` */
export function buildFolderSegments(p: {
  workDate: string;
  department: string;
  fullName: string;
  code: string;
}): string[] {
  const [y, m] = p.workDate.split("-");
  return [
    "Work Updates",
    y!,
    MONTHS[Number(m) - 1] ?? "Unknown",
    clean(p.department),
    `${clean(p.fullName)} - ${clean(p.code)}`,
    p.workDate,
  ];
}

export const buildFolderPath = (p: Parameters<typeof buildFolderSegments>[0]) => buildFolderSegments(p).join("/");

/**
 * Walks the segments under the root, finding or creating each folder. Ids are cached by full path
 * (per root). Two first syncs can both miss the cache and create the same folder: the first id
 * cached wins, and the loser trashes the folder it made (unless Drive returned the same one).
 */
export async function resolveFolder(
  db: SupabaseClient<Database>,
  drive: DriveClient,
  rootId: string,
  segments: string[],
): Promise<string> {
  const cached = async (path: string) => {
    const { data, error } = await db.from("drive_folders").select("folder_id").eq("path", path).maybeSingle();
    if (error) throw error;
    return data?.folder_id ?? null;
  };
  let parent = rootId;
  for (let i = 1; i <= segments.length; i++) {
    const path = `${rootId}:${segments.slice(0, i).join("/")}`;
    const hit = await cached(path);
    if (hit) {
      parent = hit;
      continue;
    }
    const created = await drive.createFolder(parent, segments[i - 1]!);
    const { data: won, error } = await db
      .from("drive_folders")
      .upsert({ path, folder_id: created }, { onConflict: "path", ignoreDuplicates: true })
      .select("folder_id");
    if (error) throw error;
    if (won.length) {
      parent = created;
      continue;
    }
    const winner = await cached(path);
    if (!winner) throw new Error("drive_folder_cache");
    if (winner !== created) {
      await drive.trashFile(created).catch((e) => console.error("Could not trash a duplicate Drive folder:", (e as Error).message));
    }
    parent = winner;
  }
  return parent;
}
