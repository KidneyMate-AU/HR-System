import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/lib/database.types";

vi.mock("@/lib/tokens/tokens", () => ({
  issueToken: vi.fn(async () => ({ token: "tok", expiresAt: new Date() })),
}));

const { createEmployeeRecord } = await import("@/lib/employees/account-service");

/** A query builder whose every call chains, resolving to `result`. */
function chain(result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "limit", "ilike", "insert", "delete", "update"]) q[m] = () => q;
  q.maybeSingle = () => Promise.resolve(result);
  q.then = (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) => Promise.resolve(result).then(ok, fail);
  return q;
}

function fakeClient(createUser: ReturnType<typeof vi.fn>) {
  const tables: Record<string, unknown> = {
    employees: { data: [], error: null },
    departments: { data: { id: "d" }, error: null },
    app_users: { data: [], error: null },
  };
  return {
    from: (table: string) => chain(tables[table]),
    auth: { admin: { createUser, deleteUser: vi.fn(async () => ({ error: null })) } },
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
  vi.stubEnv("RESEND_API_KEY", undefined);
  vi.stubEnv("RESEND_FROM", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("createEmployeeRecord when the password policy rejects the username", () => {
  it("retries createUser without a password, keeping the ban", async () => {
    const createUser = vi
      .fn()
      .mockResolvedValueOnce({ data: { user: null }, error: { code: "weak_password", status: 422 } })
      .mockResolvedValueOnce({ data: { user: { id: "u1" } }, error: null });

    const res = await createEmployeeRecord(fakeClient(createUser), input, "admin");

    expect(createUser).toHaveBeenCalledTimes(2);
    expect(createUser.mock.calls[0]![0]).toEqual({
      email: input.email,
      email_confirm: true,
      ban_duration: "876000h",
      password: "AlBo",
    });
    expect(createUser.mock.calls[1]![0]).toEqual({
      email: input.email,
      email_confirm: true,
      ban_duration: "876000h",
    });
    expect(res).toEqual({
      ok: true,
      employeeId: "u1",
      delivery: { emailed: false, link: "http://staff.test/activate?token=tok", reason: "not_configured" },
    });
  });

  it("fails before creating anything when the staff origin is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_STAFF_ORIGIN", undefined);
    const createUser = vi.fn();
    const res = await createEmployeeRecord(fakeClient(createUser), input, "admin");
    expect(res.ok).toBe(false);
    expect(createUser).not.toHaveBeenCalled();
  });
});
