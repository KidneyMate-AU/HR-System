import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";

export type NotificationItem = {
  id: string;
  kind: string;
  title: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
};
export type NotificationFeed = { unread: number; items: NotificationItem[] };

/** The signed-in user's latest 20 notifications plus the unread count (RLS scopes both). */
export async function loadNotifications(): Promise<NotificationFeed> {
  const db = await createServerSupabase();
  const [list, count] = await Promise.all([
    db
      .from("notifications")
      .select("id, kind, title, link, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(20),
    db.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
  ]);
  if (list.error || count.error) throw new Error("Could not load notifications");
  return { unread: count.count ?? 0, items: list.data };
}
