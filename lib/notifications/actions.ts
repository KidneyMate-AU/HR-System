"use server";

import { z } from "zod";
import { getCurrentAppUser } from "@/lib/auth/guards";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadNotifications, type NotificationFeed } from "./queries";

const EMPTY: NotificationFeed = { unread: 0, items: [] };

export async function fetchNotifications(): Promise<NotificationFeed> {
  if (!(await getCurrentAppUser())) return EMPTY;
  try {
    return await loadNotifications();
  } catch {
    return EMPTY;
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  if (!z.string().uuid().safeParse(id).success || !(await getCurrentAppUser())) return;
  const db = await createServerSupabase();
  await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).is("read_at", null);
}

export async function markAllNotificationsRead(): Promise<void> {
  if (!(await getCurrentAppUser())) return;
  const db = await createServerSupabase();
  await db.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
}
