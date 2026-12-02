import { describe, expect, it } from "vitest";
import { DISCORD_KINDS, discordMessage } from "@/lib/discord/message";

describe("discordMessage", () => {
  it("uses the fixed label, the mention and the link only", () => {
    expect(discordMessage("task_assigned", "123", "https://staff.example/tasks")).toEqual({
      content: "New task assigned <@123> — https://staff.example/tasks",
      allowed_mentions: { users: ["123"] },
    });
  });
  it("omits the mention when unlinked and mentions nobody", () => {
    expect(discordMessage("task_overdue", null, "https://s/x")).toEqual({
      content: "Task overdue — https://s/x",
      allowed_mentions: { users: [] },
    });
  });
  it("never accepts a title, and refuses a non-numeric mention id", () => {
    expect(discordMessage.length).toBe(3);
    const m = discordMessage("task_due", "@everyone", "https://s/x")!;
    expect(m.content).toBe("Task due tomorrow — https://s/x");
    expect(m.allowed_mentions.users).toEqual([]);
  });
  it("returns null for kinds that never go to Discord", () => {
    for (const k of ["invoice_submitted", "payment_recorded", "agreement_issued", "request_update", "document_added"]) {
      expect(discordMessage(k, "1", "https://s")).toBeNull();
    }
  });
  it("matches the kind table", () => {
    expect(Object.keys(DISCORD_KINDS).sort()).toEqual(
      ["attendance_correction_requested", "attendance_rejected", "availability_request", "missing_clock_off", "task_assigned", "task_due", "task_overdue", "work_update_changes", "work_update_reminder"].sort(),
    );
  });
});
