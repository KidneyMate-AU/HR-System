import { describe, expect, it } from "vitest";
import { isAdminSessionExpired, resolvePortal, rewritePath } from "@/lib/portal";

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
});

describe("isAdminSessionExpired", () => {
  const H12 = 12 * 3600 * 1000;
  it("handles boundaries", () => {
    expect(isAdminSessionExpired(null, 0)).toBe(false);
    expect(isAdminSessionExpired(0, H12)).toBe(false);
    expect(isAdminSessionExpired(0, H12 + 1)).toBe(true);
  });
});
