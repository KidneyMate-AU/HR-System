import { describe, expect, it } from "vitest";
import { guardDecision } from "@/lib/auth/guard-decision";

const row = (role: string, status: string) => ({ role, status });

describe("guardDecision", () => {
  it("no auth user goes to login", () => {
    expect(guardDecision({ hasAuthUser: false, row: null, portal: "admin" })).toEqual({ kind: "login" });
  });
  it("auth user with hidden row is forbidden", () => {
    expect(guardDecision({ hasAuthUser: true, row: null, portal: "employee" })).toEqual({ kind: "forbidden" });
    expect(guardDecision({ hasAuthUser: true, row: null, portal: "admin" })).toEqual({ kind: "forbidden" });
  });
  it("suspended or invited accounts are forbidden", () => {
    expect(guardDecision({ hasAuthUser: true, row: row("employee", "suspended"), portal: "employee" }).kind).toBe("forbidden");
    expect(guardDecision({ hasAuthUser: true, row: row("admin", "invited"), portal: "admin", aal: "aal2" }).kind).toBe("forbidden");
  });
  it("wrong role on either portal is forbidden", () => {
    expect(guardDecision({ hasAuthUser: true, row: row("employee", "active"), portal: "admin", aal: "aal2" }).kind).toBe("forbidden");
    expect(guardDecision({ hasAuthUser: true, row: row("admin", "active"), portal: "employee" }).kind).toBe("forbidden");
  });
  it("admin at aal1 goes to mfa, aal2 is ok", () => {
    expect(guardDecision({ hasAuthUser: true, row: row("admin", "active"), portal: "admin", aal: "aal1" }).kind).toBe("mfa");
    expect(guardDecision({ hasAuthUser: true, row: row("admin", "active"), portal: "admin", aal: "aal2" }).kind).toBe("ok");
  });
  it("employee onboarding and active are ok", () => {
    expect(guardDecision({ hasAuthUser: true, row: row("employee", "onboarding"), portal: "employee" }).kind).toBe("ok");
    expect(guardDecision({ hasAuthUser: true, row: row("employee", "active"), portal: "employee" }).kind).toBe("ok");
  });
});
