export const DISCORD_PURPOSES = ["tasks", "availability", "attendance", "work_updates"] as const;
export type DiscordPurpose = (typeof DISCORD_PURPOSES)[number];

/** The only notification kinds that reach Discord, with the fixed label each one carries. */
export const DISCORD_KINDS: Record<string, { purpose: DiscordPurpose; label: string }> = {
  task_assigned: { purpose: "tasks", label: "New task assigned" },
  task_due: { purpose: "tasks", label: "Task due tomorrow" },
  task_overdue: { purpose: "tasks", label: "Task overdue" },
  availability_request: { purpose: "availability", label: "Availability requested" },
  missing_clock_off: { purpose: "attendance", label: "Missing clock-off" },
  attendance_rejected: { purpose: "attendance", label: "Attendance needs your attention" },
  attendance_correction_requested: { purpose: "attendance", label: "Attendance needs your attention" },
  work_update_reminder: { purpose: "work_updates", label: "Work update reminder" },
  work_update_changes: { purpose: "work_updates", label: "Work update changes requested" },
};

/**
 * The whole message: a fixed label, the person's mention when linked, one link. The notification
 * title is never used, and only that one user may be mentioned. Null for kinds Discord never gets.
 */
export function discordMessage(kind: string, mentionId: string | null, link: string) {
  const entry = DISCORD_KINDS[kind];
  if (!entry) return null;
  const mention = mentionId && /^\d+$/.test(mentionId) ? mentionId : null;
  return {
    content: `${entry.label}${mention ? ` <@${mention}>` : ""} — ${link}`,
    allowed_mentions: { users: mention ? [mention] : [] },
  };
}
