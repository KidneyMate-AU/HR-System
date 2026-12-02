import { describe, expect, it } from "vitest";
import {
  adminIdleDecision,
  isAdminSessionExpired,
  isPublicPath,
  portalFromHeaders,
  requestHost,
  resolvePortal,
  rewritePath,
  shouldRefreshAdminActivity,
} from "@/lib/portal";

describe("resolvePortal", () => {
  it("detects admin hosts", () => {
    expect(resolvePortal("admin.localhost:3000")).toBe("admin");
    expect(resolvePortal("ADMIN.kidneymate.com.au")).toBe("admin");
  });
  it("defaults to staff", () => {
    expect(resolvePortal("staff.kidneymate.com.au")).toBe("staff");
    expect(resolvePortal("kidneymate-hr.netlify.app")).toBe("staff");
    expect(resolvePortal(null)).toBe("staff");
  });
});

describe("requestHost", () => {
  const portalOf = (xfh: string | null, host: string | null) => resolvePortal(requestHost(xfh, host));

  it("honours X-Forwarded-Host only for loopback Host (the internal server-action fetch)", () => {
    expect(portalOf("admin.localhost:3000", "localhost:3000")).toBe("admin");
    expect(requestHost("admin.example.com, proxy.internal", "127.0.0.1:3000")).toBe("admin.example.com");
    expect(requestHost("admin.localhost:3000", "[::1]:3000")).toBe("admin.localhost:3000");
  });
  it("ignores a spoofed X-Forwarded-Host on a real host", () => {
    expect(portalOf("admin.kidneymate.com.au", "staff.kidneymate.com.au")).toBe("staff");
    expect(portalOf("admin.localhost:3000", "staff.localhost:3000")).toBe("staff");
  });
  it("uses Host when there is no forwarded host", () => {
    expect(portalOf(null, "admin.localhost:3000")).toBe("admin");
    expect(requestHost("", "localhost:3000")).toBe("localhost:3000");
    expect(requestHost(null, null)).toBeNull();
  });
});

describe("rewritePath", () => {
  it("prefixes the portal", () => {
    expect(rewritePath("admin", "/")).toEqual({ kind: "rewrite", path: "/admin" });
    expect(rewritePath("staff", "/profile")).toEqual({ kind: "rewrite", path: "/staff/profile" });
    expect(rewritePath("admin", "/administrator")).toEqual({
      kind: "rewrite",
      path: "/admin/administrator",
    });
  });
  it("blocks direct portal prefixes", () => {
    expect(rewritePath("staff", "/admin/settings")).toEqual({ kind: "not_found" });
    expect(rewritePath("admin", "/staff")).toEqual({ kind: "not_found" });
  });
  it("serves the account link pages on the staff portal only", () => {
    expect(rewritePath("staff", "/activate")).toEqual({ kind: "rewrite", path: "/staff/activate" });
    expect(rewritePath("staff", "/reset-password")).toEqual({ kind: "rewrite", path: "/staff/reset-password" });
    expect(rewritePath("staff", "/auth/callback")).toEqual({ kind: "rewrite", path: "/staff/auth/callback" });
    expect(rewritePath("admin", "/auth/callback")).toEqual({ kind: "not_found" });
    expect(rewritePath("admin", "/activate")).toEqual({ kind: "not_found" });
    expect(rewritePath("admin", "/reset-password")).toEqual({ kind: "not_found" });
  });
});

describe("portalFromHeaders", () => {
  const headers = (values: Record<string, string>) => new Headers(values);
  it("resolves the portal the browser asked for", () => {
    expect(portalFromHeaders(headers({ host: "staff.localhost:3000" }))).toBe("staff");
    expect(portalFromHeaders(headers({ host: "admin.localhost:3000" }))).toBe("admin");
    expect(portalFromHeaders(headers({ host: "localhost:3000", "x-forwarded-host": "admin.localhost:3000" }))).toBe(
      "admin",
    );
  });
  it("ignores a spoofed forwarded host on a real host", () => {
    expect(
      portalFromHeaders(headers({ host: "admin.kidneymate.com.au", "x-forwarded-host": "staff.kidneymate.com.au" })),
    ).toBe("admin");
  });
});

describe("isPublicPath", () => {
  it("lets anyone reach the staff sign-in and account link pages", () => {
    expect(isPublicPath("staff", "/login")).toBe(true);
    expect(isPublicPath("staff", "/activate")).toBe(true);
    expect(isPublicPath("staff", "/reset-password")).toBe(true);
  });
  it("keeps everything else on the staff portal behind sign-in", () => {
    expect(isPublicPath("staff", "/")).toBe(false);
    expect(isPublicPath("staff", "/profile")).toBe(false);
    expect(isPublicPath("staff", "/onboarding")).toBe(false);
    expect(isPublicPath("staff", "/mfa")).toBe(false);
    expect(isPublicPath("staff", "/activate/extra")).toBe(false);
  });
  it("keeps the admin portal's public pages to sign-in and MFA", () => {
    expect(isPublicPath("admin", "/login")).toBe(true);
    expect(isPublicPath("admin", "/mfa")).toBe(true);
    expect(isPublicPath("admin", "/")).toBe(false);
    expect(isPublicPath("admin", "/activate")).toBe(false);
    expect(isPublicPath("admin", "/reset-password")).toBe(false);
  });
});

describe("isAdminSessionExpired", () => {
  const H12 = 12 * 3600 * 1000;
  it("handles boundaries", () => {
    expect(isAdminSessionExpired(null, 0)).toBe(false);
    expect(isAdminSessionExpired(0, H12)).toBe(false);
    expect(isAdminSessionExpired(0, H12 + 1)).toBe(true);
  });
});

describe("shouldRefreshAdminActivity", () => {
  it("rewrites the cookie only once it is over 60 s old (or missing)", () => {
    expect(shouldRefreshAdminActivity(0, 59_000)).toBe(false);
    expect(shouldRefreshAdminActivity(0, 60_000)).toBe(false);
    expect(shouldRefreshAdminActivity(0, 61_000)).toBe(true);
    expect(shouldRefreshAdminActivity(null, 0)).toBe(true);
  });
  it("rewrites a timestamp from the future", () => {
    expect(shouldRefreshAdminActivity(10_000, 0)).toBe(true);
  });
});

describe("adminIdleDecision", () => {
  const H12 = 12 * 3600 * 1000;
  it("treats a missing activity cookie as expired", () => {
    expect(adminIdleDecision(null, 0)).toBe("expired");
  });
  it("expires after 12 h idle", () => {
    expect(adminIdleDecision(0, H12 + 1)).toBe("expired");
    expect(adminIdleDecision(0, H12)).toBe("refresh");
  });
  it("keeps a fresh cookie and refreshes a stale one", () => {
    expect(adminIdleDecision(0, 59_000)).toBe("keep");
    expect(adminIdleDecision(0, 61_000)).toBe("refresh");
  });
});
