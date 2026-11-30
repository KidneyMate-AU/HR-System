import { describe, expect, it } from "vitest";
import {
  formatInZone,
  isSupportedTimeZone,
  SUPPORTED_TIMEZONES,
  zoneShortLabel,
} from "@/lib/time/zones";

describe("isSupportedTimeZone", () => {
  it("accepts supported zones only", () => {
    expect(isSupportedTimeZone("Asia/Dhaka")).toBe(true);
    expect(isSupportedTimeZone("Australia/Melbourne")).toBe(true);
    expect(isSupportedTimeZone("UTC")).toBe(false);
    expect(isSupportedTimeZone(42)).toBe(false);
  });
  it("exposes labels", () => {
    expect(SUPPORTED_TIMEZONES.map((z) => z.label)).toEqual(["Bangladesh (Dhaka)", "Melbourne"]);
  });
  it("exposes the short city label shown beside the clock", () => {
    expect(zoneShortLabel("Asia/Dhaka")).toBe("Dhaka");
    expect(zoneShortLabel("Australia/Melbourne")).toBe("Melbourne");
  });
});

describe("formatInZone", () => {
  const p = "yyyy-MM-dd HH:mm";
  it("Melbourne after DST start", () => {
    expect(formatInZone(new Date("2026-10-03T23:30:00Z"), "Australia/Melbourne", p)).toBe("2026-10-04 10:30");
  });
  it("Melbourne before DST end", () => {
    expect(formatInZone(new Date("2026-04-04T14:30:00Z"), "Australia/Melbourne", p)).toBe("2026-04-05 01:30");
  });
  it("Dhaka", () => {
    expect(formatInZone(new Date("2026-11-30T03:00:00Z"), "Asia/Dhaka", "HH:mm")).toBe("09:00");
  });
});
