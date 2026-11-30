import { describe, expect, it } from "vitest";
import { taskBucket, taskSchema, validateTaskFile } from "./schema";

describe("tasks schema", () => {
  it("buckets by due date", () => {
    const today = "2026-12-10";
    expect(taskBucket({ status: "todo", dueDate: "2026-12-09" }, today)).toBe("overdue");
    expect(taskBucket({ status: "todo", dueDate: "2026-12-13" }, today)).toBe("soon");
    expect(taskBucket({ status: "todo", dueDate: null }, today)).toBe("upcoming");
    expect(taskBucket({ status: "submitted", dueDate: "2026-12-01" }, today)).toBe("done");
  });
  it("rejects a due date before the start date", () => {
    const base = { title: "t", description: "", assigneeKind: "employee", assigneeId: crypto.randomUUID(), priority: "normal" };
    expect(taskSchema.safeParse({ ...base, startDate: "2026-12-10", dueDate: "2026-12-09" }).success).toBe(false);
    expect(taskSchema.safeParse({ ...base, startDate: "", dueDate: "2026-12-09" }).success).toBe(true);
  });
  it("validates attachments", () => {
    expect(validateTaskFile({ mimeType: "text/csv", sizeBytes: 5 })).toBeNull();
    expect(validateTaskFile({ mimeType: "application/zip", sizeBytes: 5 })).not.toBeNull();
    expect(validateTaskFile({ mimeType: "text/plain", sizeBytes: 11e6 })).not.toBeNull();
  });
});
