import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/lib/database.types";

vi.mock("@/lib/tokens/tokens", () => ({
  issueToken: vi.fn(async () => ({ token: "tok", expiresAt: new Date() })),
}));
vi.mock("@/lib/branding", () => ({ getBranding: vi.fn(async () => ({ orgName: "Org" })) }));
vi.mock("@/lib/email/templates", () => ({
  renderEmail: vi.fn(async () => ({ subject: "s", html: "<p>h</p>", text: "t" })),
}));
const sendEmail = vi.fn();
vi.mock("@/lib/email/send", () => ({
  isEmailConfigured: () => true,
  sendEmail: (...args: unknown[]) => sendEmail(...args),
}));

const { createEmployeeRecord, resendActivationLink, sendPasswordResetLink } = await import(
  "@/lib/employees/account-service"
);

function chain(result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "limit", "ilike", "insert", "delete", "update"]) q[m] = () => q;
  q.maybeSingle = () => Promise.resolve(result);
  q.then = (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) => Promise.resolve(result).then(ok, fail);
  return q;
}

function fakeClient(status: string) {
  const tables: Record<string, unknown> = {
    employees: { data: [], error: null },
    departments: { data: { id: "d" }, error: null },
    app_users: {
      data: status
        ? { id: "u1", full_name: "Al Bo", status, status_before_suspension: null, role: "employee", employees: { onboarding_submitted_at: null } }
        : [],
      error: null,
    },
  };
  return {
    from: (table: string) => chain(tables[table]),
    auth: {
      admin: {
        createUser: vi.fn(async () => ({ data: { user: { id: "u1" } }, error: null })),
        getUserById: vi.fn(async () => ({ data: { user: { email: "al.bo@kidneymate.test" } }, error: null })),
        deleteUser: vi.fn(async () => ({ error: null })),
      },
    },
  } as unknown as SupabaseClient<Database>;
}

const input = {
  fullName: "Al Bo",
  email: "al.bo@kidneymate.test",
  employeeCode: "AB-1",
  jobTitle: "Role",
  departmentId: "0b5f8a52-0d3c-4c47-9a53-2f0e3c9b5d11",
  startDate: "2026-12-01",
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_STAFF_ORIGIN", "http://staff.test");
  sendEmail.mockResolvedValue({ sent: false, reason: "failed", message: "boom" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("when the email send fails after the token is issued", () => {
  it("create returns the link with reason failed", async () => {
    const res = await createEmployeeRecord(fakeClient(""), input, "admin");
    expect(res).toEqual({
      ok: true,
      employeeId: "u1",
      delivery: { emailed: false, link: "http://staff.test/activate?token=tok", reason: "failed" },
    });
  });

  it("resend activation returns the link with reason failed", async () => {
    const res = await resendActivationLink(fakeClient("invited"), "u1", "admin");
    expect(res).toEqual({
      ok: true,
      delivery: { emailed: false, link: "http://staff.test/activate?token=tok", reason: "failed" },
    });
  });

  it("password reset returns the link with reason failed", async () => {
    const res = await sendPasswordResetLink(fakeClient("active"), "u1", "admin");
    expect(res).toEqual({
      ok: true,
      delivery: { emailed: false, link: "http://staff.test/reset-password?token=tok", reason: "failed" },
    });
  });

  it("a send that throws is reported the same way", async () => {
    sendEmail.mockRejectedValue(new Error("network"));
    const res = await sendPasswordResetLink(fakeClient("active"), "u1", "admin");
    expect(res).toMatchObject({ ok: true, delivery: { emailed: false, reason: "failed" } });
  });
});
