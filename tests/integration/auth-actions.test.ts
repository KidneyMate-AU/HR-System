import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { resolveStaffLogin } from "@/lib/auth/staff-login";
import { checkRateLimit } from "@/lib/rate-limit";

describe("resolveStaffLogin", () => {
  it("resolves an active employee", async () => {
    expect(await resolveStaffLogin("JohnSmith")).toEqual({ email: "john.smith@kidneymate.test" });
  });
  it("is case-insensitive and trimmed", async () => {
    expect(await resolveStaffLogin("  johnsmith ")).toEqual({ email: "john.smith@kidneymate.test" });
  });
  it("rejects suspended, admin and unknown users", async () => {
    expect(await resolveStaffLogin("JaneDoe")).toBeNull();
    expect(await resolveStaffLogin("KidneyMateAdmin")).toBeNull();
    expect(await resolveStaffLogin("Nobody")).toBeNull();
  });
});

describe("checkRateLimit", () => {
  it("allows up to the limit then blocks", async () => {
    const key = `test:${randomUUID()}`;
    const results = [
      await checkRateLimit(key, 2, 60),
      await checkRateLimit(key, 2, 60),
      await checkRateLimit(key, 2, 60),
    ];
    expect(results).toEqual([true, true, false]);
  });
});
