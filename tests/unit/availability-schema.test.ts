import { describe, expect, it } from "vitest";
import { availabilitySchema, toRpcWindows } from "@/lib/availability/schema";

const base = { periodStart: "2026-10-05", periodEnd: "2026-10-11", entryTz: "Australia/Melbourne", requestId: null };
const day = (date: string, windows: { start: string; end: string }[], unavailable = false) => ({ date, unavailable, windows });
const week = ["05", "06", "07", "08", "09", "10", "11"].map((d) => day(`2026-10-${d}`, []));
const parse = (days: ReturnType<typeof day>[]) => {
  const map = new Map(week.map((d) => [d.date, d]));
  for (const d of days) map.set(d.date, d);
  return availabilitySchema.safeParse({ ...base, days: [...map.values()] });
};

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
  it("enforces the period shape and full date coverage", () => {
    const ok = { ...base, days: week };
    expect(availabilitySchema.safeParse(ok).success).toBe(true);
    expect(availabilitySchema.safeParse({ ...ok, days: week.slice(1) }).success).toBe(false);
    expect(availabilitySchema.safeParse({ ...ok, days: [...week, week[0]] }).success).toBe(false);
    expect(availabilitySchema.safeParse({ ...ok, periodStart: "2026-10-06", periodEnd: "2026-10-12" }).success).toBe(false); // not Monday
    expect(availabilitySchema.safeParse({ ...ok, periodEnd: "2026-10-18" }).success).toBe(false);
    const fortnight = ["05","06","07","08","09","10","11","12","13","14","15","16","17","18"].map((d) => day(`2026-10-${d}`, []));
    const f = { ...base, periodEnd: "2026-10-18", days: fortnight };
    expect(availabilitySchema.safeParse(f).success).toBe(false);
    expect(availabilitySchema.safeParse({ ...f, requestId: "3f2b8a0e-6c1d-4e5f-9a7b-1c2d3e4f5a6b" }).success).toBe(true);
  });
  it("rejects impossible dates", () => {
    expect(availabilitySchema.safeParse({ ...base, periodStart: "2026-02-31", periodEnd: "2026-03-06", days: [] }).success).toBe(false);
  });
  it("converts across the Melbourne DST change to the right instants and work date", () => {
    const input = availabilitySchema.parse({ ...base, periodStart: "2026-09-28", periodEnd: "2026-10-04",
      days: ["28", "29", "30"].map((d) => day(`2026-09-${d}`, [])).concat(["01", "02", "03"].map((d) => day(`2026-10-${d}`, []))).concat([day("2026-10-04", [{ start: "09:00", end: "17:00" }])]) });
    input.days[0]!.unavailable = true;
    const [u, w] = toRpcWindows(input, "Australia/Melbourne");
    expect(w).toMatchObject({ work_date: "2026-10-04", starts_at: "2026-10-03T22:00:00.000Z", ends_at: "2026-10-04T06:00:00.000Z" });
    expect(u).toMatchObject({ work_date: "2026-09-28", unavailable: true, starts_at: null });
  });
});
