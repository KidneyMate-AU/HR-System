import { describe, expect, it } from "vitest";
import { ADMIN_NAV, isNavItemActive, STAFF_NAV } from "@/components/shell/nav-config";

describe("nav config", () => {
  it("lists the sections in order", () => {
    expect(ADMIN_NAV.map((i) => i.label)).toEqual(["Overview", "Employees", "Work Updates", "Tasks", "Requests", "Settings"]);
    expect(ADMIN_NAV.map((i) => [i.href, i.label])).toEqual([
      ["/", "Overview"],
      ["/employees", "Employees"],
      ["/work-updates", "Work Updates"],
      ["/tasks", "Tasks"],
      ["/requests", "Requests"],
      ["/settings", "Settings"],
    ]);
    expect(STAFF_NAV.map((i) => [i.href, i.label])).toEqual([
      ["/", "Home"],
      ["/tasks", "Tasks"],
      ["/work-updates", "Work Updates"],
      ["/requests", "Requests"],
      ["/profile", "Profile"],
    ]);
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
