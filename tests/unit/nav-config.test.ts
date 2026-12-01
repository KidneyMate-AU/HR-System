import { describe, expect, it } from "vitest";
import { ADMIN_NAV, isNavItemActive, STAFF_NAV, staffNavFor } from "@/components/shell/nav-config";

describe("nav config", () => {
  it("lists the sections in order", () => {
    expect(ADMIN_NAV.map((i) => [i.href, i.label])).toEqual([
      ["/", "Overview"],
      ["/employees", "People"],
      ["/attendance", "Attendance"],
      ["/availability", "Availability"],
      ["/approvals", "Approvals"],
      ["/work-updates", "Work Updates"],
      ["/tasks", "Tasks"],
      ["/finance", "Finance"],
      ["/requests", "Requests"],
      ["/reports", "Reports"],
      ["/settings", "Settings"],
    ]);
    expect(STAFF_NAV.map((i) => [i.href, i.label])).toEqual([
      ["/", "Home"],
      ["/attendance", "Attendance"],
      ["/availability", "Availability"],
      ["/tasks", "Tasks"],
      ["/work-updates", "Work Updates"],
      ["/payments", "Payments"],
      ["/agreements", "Agreements"],
      ["/requests", "Requests"],
      ["/profile", "Profile"],
    ]);
  });

  it("hides contractor-only items from employees", () => {
    expect(staffNavFor("employee").map((i) => i.href)).not.toContain("/payments");
    expect(staffNavFor("contractor").map((i) => i.href)).toContain("/payments");
  });

  it("matches home exactly and other sections by prefix", () => {
    expect(isNavItemActive("/", "/")).toBe(true);
    expect(isNavItemActive("/", "/settings")).toBe(false);
    expect(isNavItemActive("/settings", "/settings")).toBe(true);
    expect(isNavItemActive("/settings", "/settings/departments")).toBe(true);
    expect(isNavItemActive("/settings", "/settingsx")).toBe(false);
  });

  it("ignores a leaked portal prefix", () => {
    expect(isNavItemActive("/", "/admin")).toBe(true);
    expect(isNavItemActive("/profile", "/staff/profile")).toBe(true);
  });
});
