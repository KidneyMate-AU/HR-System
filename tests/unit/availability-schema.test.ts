import { describe, expect, it } from "vitest";
import { availabilitySchema, toRpcWindows } from "@/lib/availability/schema";

const base = { periodStart: "2026-10-05", periodEnd: "2026-10-11", entryTz: "Australia/Melbourne", requestId: null };
const day = (date: string, windows: { start: string; end: string }[], unavailable = false) => ({ date, unavailable, windows });
const parse = (days: ReturnType<typeof day>[]) => availabilitySchema.safeParse({ ...base, days });

describe("availabilitySchema", () => {
  it("accepts ordered, non-overlapping windows (touching is fine)", () => {
    expect(parse([day("2026-10-05", [{ start: "09:00", end: "12:00" }, { start: "12:00", end: "17:00" }])]).success).toBe(true);
  });
  it("rejects end not after start and bad times", () => {
    expect(parse([day("2026-10-05", [{ start: "17:00", end: "09:00" }])]).success).toBe(false);
    expect(parse([day("2026-10-05", [{ start: "09:00", end: "09:00" }])]).success).toBe(false);
    expect(parse([day("2026-10-05", [{ start: "9:00", end: "10:00" }])]).success).toBe(false);
  });
  it("rejects overlaps regardless of entry order", () => {
    expect(parse([day("2026-10-05", [{ start: "13:00", end: "17:00" }, { start: "09:00", end: "14:00" }])]).success).toBe(false);
  });
  it("rejects windows on an unavailable day and dates outside the period", () => {
    expect(parse([day("2026-10-05", [{ start: "09:00", end: "10:00" }], true)]).success).toBe(false);
    expect(parse([day("2026-10-12", [])]).success).toBe(false);
  });
  it("converts across the Melbourne DST change to the right instants and work date", () => {
    const input = availabilitySchema.parse({ ...base, periodStart: "2026-10-04", periodEnd: "2026-10-10",
      days: [day("2026-10-04", [{ start: "09:00", end: "17:00" }]), day("2026-10-05", [], true)] });
    const [w, u] = toRpcWindows(input, "Australia/Melbourne");
    expect(w).toMatchObject({ work_date: "2026-10-04", starts_at: "2026-10-03T22:00:00.000Z", ends_at: "2026-10-04T06:00:00.000Z" });
    expect(u).toMatchObject({ work_date: "2026-10-05", unavailable: true, starts_at: null });
  });
});
