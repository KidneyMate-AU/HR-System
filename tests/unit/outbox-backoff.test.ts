import { describe, expect, it } from "vitest";
import { backoffMs, MAX_ATTEMPTS } from "@/lib/outbox/backoff";

describe("outbox back-off", () => {
  it("doubles each attempt in minutes", () => {
    expect([1, 2, 3, 4].map((n) => backoffMs(n) / 60_000)).toEqual([2, 4, 8, 16]);
  });
  it("caps at six hours", () => {
    expect(backoffMs(9)).toBe(6 * 3_600_000);
    expect(backoffMs(MAX_ATTEMPTS)).toBe(6 * 3_600_000);
  });
});
