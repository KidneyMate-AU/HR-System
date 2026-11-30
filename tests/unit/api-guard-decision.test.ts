import { describe, expect, it } from "vitest";
import { apiAccessAllowed } from "@/lib/auth/api-guard-decision";

const now = 1_000_000_000_000;
const admin = { role: "admin", status: "active", aal: "aal2", adminSeenMs: now - 1000, nowMs: now };

describe("apiAccessAllowed", () => {
  it("admits a fresh aal2 admin", () => expect(apiAccessAllowed(admin)).toBe(true));
  it("refuses an admin without aal2", () => expect(apiAccessAllowed({ ...admin, aal: "aal1" })).toBe(false));
  it("refuses an admin with a missing or expired activity cookie", () => {
    expect(apiAccessAllowed({ ...admin, adminSeenMs: null })).toBe(false);
    expect(apiAccessAllowed({ ...admin, adminSeenMs: now - 13 * 3600 * 1000 })).toBe(false);
  });
  it("refuses an inactive admin", () => expect(apiAccessAllowed({ ...admin, status: "suspended" })).toBe(false));
  it("admits onboarding and active employees only", () => {
    const e = { role: "employee", aal: null, adminSeenMs: null, nowMs: now };
    expect(apiAccessAllowed({ ...e, status: "onboarding" })).toBe(true);
    expect(apiAccessAllowed({ ...e, status: "active" })).toBe(true);
    expect(apiAccessAllowed({ ...e, status: "suspended" })).toBe(false);
    expect(apiAccessAllowed({ ...e, status: "invited" })).toBe(false);
  });
});
