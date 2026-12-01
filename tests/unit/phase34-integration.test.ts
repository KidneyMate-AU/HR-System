import { describe, expect, it } from "vitest";
import { hoursLine, pickRecordedHours, summaryMarkdown } from "@/lib/drive/sync";
import { outstandingWorkDates } from "@/lib/work-updates/outstanding";

const base = { today: "2026-12-10", approvedDates: [] as string[] };

describe("outstandingWorkDates", () => {
  it("lists a worked date with no update, a pending one and one with changes requested; newest first", () => {
    const r = outstandingWorkDates({
      ...base, workedDates: ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-07"],
      updates: [{ workDate: "2026-12-09", status: "pending" }, { workDate: "2026-12-08", status: "changes_requested" }, { workDate: "2026-12-07", status: "submitted" }],
    });
    expect(r).toEqual([
      { date: "2026-12-10", label: "not submitted" }, { date: "2026-12-09", label: "pending" }, { date: "2026-12-08", label: "changes requested" },
    ]);
  });
  it("counts an approved day without a shift, and ignores reviewed updates and dates with no work", () => {
    const r = outstandingWorkDates({ ...base, workedDates: ["2026-12-05"], approvedDates: ["2026-12-06", "2026-12-05"], updates: [{ workDate: "2026-12-05", status: "reviewed" }] });
    expect(r).toEqual([{ date: "2026-12-06", label: "not submitted" }]);
  });
  it("looks back 14 days only and ignores the future", () => {
    const r = outstandingWorkDates({ ...base, workedDates: ["2026-11-26", "2026-11-25", "2026-12-11"], updates: [] });
    expect(r.map((x) => x.date)).toEqual(["2026-11-26"]);
  });
});

describe("recorded hours", () => {
  it("prefers the latest approved version over a newer pending one", () => {
    const h = pickRecordedHours([{ net_min: 400, approved_at: null }, { net_min: 450, approved_at: "2026-12-01T00:00:00Z" }, { net_min: 300, approved_at: "2026-11-01T00:00:00Z" }]);
    expect(h).toEqual({ minutes: 450, approved: true });
    expect(hoursLine(h!)).toBe("- Recorded hours: 7h 30m (approved)");
  });
  it("falls back to the latest version, labelled pending, and to nothing when there is none", () => {
    const h = pickRecordedHours([{ net_min: 95, approved_at: null }, { net_min: 60, approved_at: null }]);
    expect(hoursLine(h!)).toBe("- Recorded hours: 1h 35m (pending)");
    expect(pickRecordedHours([])).toBeNull();
  });
  it("appears in the summary only when known", () => {
    const u = { fullName: "A", department: "D", workDate: "2026-12-01", status: "submitted", summary: "x", links: [] };
    expect(summaryMarkdown({ ...u, hours: { minutes: 480, approved: false } })).toContain("- Recorded hours: 8h 00m (pending)");
    expect(summaryMarkdown(u)).not.toContain("Recorded hours");
  });
});

describe("summary tasks", () => {
  const u = { fullName: "A", department: "D", workDate: "2026-12-01", status: "submitted", summary: "x", links: [] };
  it("lists the linked task titles under their own heading", () => {
    expect(summaryMarkdown({ ...u, tasks: ["Fix login", "Write docs"] })).toContain("## Tasks\n\n- Fix login\n- Write docs\n");
  });
  it("says none when no task is linked", () => {
    expect(summaryMarkdown(u)).toContain("## Tasks\n\n_None_\n");
  });
});
