import { describe, expect, it } from "vitest";
import { ADMIN_ACTIVITY_COOKIE_OPTIONS, applySessionCookieOptions } from "@/lib/supabase/env";

describe("applySessionCookieOptions", () => {
  it("overrides a 400-day maxAge with 30 days", () => {
    expect(applySessionCookieOptions({ maxAge: 400 * 86400 }).maxAge).toBe(2592000);
  });
  it("keeps maxAge 0 for deletions", () => {
    expect(applySessionCookieOptions({ maxAge: 0 }).maxAge).toBe(0);
  });
  it("never includes a domain", () => {
    expect("domain" in applySessionCookieOptions({ domain: "x.com", maxAge: 5 })).toBe(false);
  });
});

describe("ADMIN_ACTIVITY_COOKIE_OPTIONS", () => {
  it("is persistent, httpOnly and domainless", () => {
    expect(ADMIN_ACTIVITY_COOKIE_OPTIONS.maxAge).toBe(2592000);
    expect(ADMIN_ACTIVITY_COOKIE_OPTIONS.httpOnly).toBe(true);
    expect("domain" in ADMIN_ACTIVITY_COOKIE_OPTIONS).toBe(false);
  });
});
