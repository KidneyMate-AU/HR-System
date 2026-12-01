import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluateWorkday } from "@/lib/attendance/evaluate";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { zonedTimeToUtc } from "@/lib/time/work-date";
import { isSupportedTimeZone, type SupportedTimeZone } from "@/lib/time/zones";
import { seededAdminClient } from "../support/admin-client";
import { deleteEmployees } from "../support/cleanup";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const tag = randomUUID().slice(0, 8);
const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:55322/postgres";
let admin: Awaited<ReturnType<typeof seededAdminClient>>;
let tz: SupportedTimeZone;
let emp: string;
let openEmp: string;
const employees: string[] = [];

async function makeEmployee(n: string): Promise<string> {
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const res = await createEmployeeRecord(
    db,
    { fullName: `Eval ${n}`, email: `zzeval${n}.${tag}@kidneymate.test`, employeeCode: `ZE${n}-${tag}`.toUpperCase(), jobTitle: "Test", departmentId: dept!.id, startDate: "2026-11-01" },
    admin.id,
  );
  if (!res.ok) throw new Error(res.error);
  employees.push(res.employeeId);
  return res.employeeId;
}

const at = (date: string, time: string) => zonedTimeToUtc(date, time, tz).toISOString();

/** Approved 09:00-17:00 availability and one shift for the date. */
async function seedDay(employeeId: string, date: string, on: string, off: string | null) {
  const { data: sub, error } = await db
    .from("availability_submissions")
    .insert({ employee_id: employeeId, period_start: date, period_end: date, entry_tz: tz, status: "approved", reviewed_at: new Date().toISOString() })
    .select("id")
    .single();
  if (error) throw error;
  const w = await db.from("availability_windows").insert({ submission_id: sub.id, work_date: date, starts_at: at(date, "09:00"), ends_at: at(date, "17:00") });
  if (w.error) throw w.error;
  const s = await db
    .from("shifts")
    .insert({ employee_id: employeeId, work_date: date, clock_on_at: at(date, on), clock_off_at: off ? at(date, off) : null, original_clock_on_at: at(date, on) })
    .select("id")
    .single();
  if (s.error) throw s.error;
  await db.from("attendance_days").upsert({ employee_id: employeeId, work_date: date, needs_evaluation: true });
  return s.data.id;
}

const day = async (employeeId: string, date: string) =>
  (await db.from("attendance_days").select("*").eq("employee_id", employeeId).eq("work_date", date).single()).data!;
const versions = async (employeeId: string, date: string) =>
  (await db.from("attendance_day_versions").select("*").eq("employee_id", employeeId).eq("work_date", date).order("evaluated_at")).data!;
/** Official = latest version with approved_at set. */
const official = async (employeeId: string, date: string) => (await versions(employeeId, date)).filter((v) => v.approved_at).at(-1);

beforeAll(async () => {
  admin = await seededAdminClient();
  const { data } = await db.from("org_settings").select("reporting_tz").single();
  if (!isSupportedTimeZone(data?.reporting_tz)) throw new Error("no reporting tz");
  tz = data.reporting_tz;
  emp = await makeEmployee("A");
  openEmp = await makeEmployee("B");
});

afterAll(async () => {
  const ids = `'{${employees.join(",")}}'::uuid[]`;
  // Replica role skips FK and append-only triggers; the rows are test data.
  execFileSync("psql", [DB_URL, "-q", "-c", `set session_replication_role = replica;
    delete from public.attendance_corrections where shift_id in (select id from public.shifts where employee_id = any(${ids}));
    delete from public.breaks where shift_id in (select id from public.shifts where employee_id = any(${ids}));
    delete from public.shifts where employee_id = any(${ids});
    delete from public.attendance_days where employee_id = any(${ids});
    delete from public.attendance_day_versions where employee_id = any(${ids});
    delete from public.attendance_events where employee_id = any(${ids});
    delete from public.availability_windows where submission_id in (select id from public.availability_submissions where employee_id = any(${ids}));
    delete from public.availability_submissions where employee_id = any(${ids});`], { stdio: "pipe" });
  await deleteEmployees(db, employees);
});

describe("evaluateWorkday", () => {
  it("auto-approves an on-time day", async () => {
    await seedDay(emp, "2026-11-02", "09:00", "17:00");
    await evaluateWorkday(db, emp, "2026-11-02");
    const d = await day(emp, "2026-11-02");
    expect(d).toMatchObject({ status: "approved", needs_evaluation: false });
    expect(await official(emp, "2026-11-02")).toMatchObject({ id: d.current_version_id, approval_mode: "auto", net_min: 480 });
  });

  it("sends a 09:31 clock-on to pending_review, and admin approval makes it manual", async () => {
    await seedDay(emp, "2026-11-03", "09:31", "17:00");
    await evaluateWorkday(db, emp, "2026-11-03");
    expect(await day(emp, "2026-11-03")).toMatchObject({ status: "pending_review" });
    expect(await official(emp, "2026-11-03")).toBeUndefined();

    const res = await admin.client.rpc("approve_attendance_day", { p_employee: emp, p_date: "2026-11-03" });
    expect(res.error).toBeNull();
    const d = await day(emp, "2026-11-03");
    expect(d.status).toBe("approved");
    expect(await official(emp, "2026-11-03")).toMatchObject({ id: d.current_version_id, approval_mode: "manual", approved_by: admin.id });
  });

  it("a correction adds a new auto-approved version and keeps the earlier approved one", async () => {
    const date = "2026-11-04";
    const shiftId = await seedDay(emp, date, "09:31", "17:00");
    await evaluateWorkday(db, emp, date);
    expect((await admin.client.rpc("approve_attendance_day", { p_employee: emp, p_date: date })).error).toBeNull();
    const first = (await official(emp, date))!;

    const fix = await admin.client.rpc("attendance_correct", { p_shift_id: shiftId, p_field: "clock_on_at", p_value: at(date, "09:00"), p_reason: "Forgot to clock on" });
    expect(fix.error).toBeNull();
    expect((await day(emp, date)).needs_evaluation).toBe(true);
    await evaluateWorkday(db, emp, date);

    const all = await versions(emp, date);
    expect(all).toHaveLength(2);
    expect(all[0]!.id).toBe(first.id);
    expect(all[0]!.approved_at).not.toBeNull();
    expect(await official(emp, date)).toMatchObject({ approval_mode: "auto" });
    expect((await official(emp, date))!.id).not.toBe(first.id);
  });

  it("an unresolved revision leaves the earlier approved version official", async () => {
    const date = "2026-11-05";
    const shiftId = await seedDay(emp, date, "09:00", "17:00");
    await evaluateWorkday(db, emp, date);
    const first = (await official(emp, date))!;

    expect((await admin.client.rpc("attendance_correct", { p_shift_id: shiftId, p_field: "clock_off_at", p_value: at(date, "20:00"), p_reason: "Left late by mistake" })).error).toBeNull();
    await evaluateWorkday(db, emp, date);

    const d = await day(emp, date);
    expect(d.status).toBe("pending_review");
    expect(d.current_version_id).not.toBe(first.id);
    expect((await official(emp, date))!.id).toBe(first.id);
    expect((await versions(emp, date)).at(-1)!.approved_at).toBeNull();
  });

  it("refuses to approve or reject an incomplete day, and rejects a pending one with a reason", async () => {
    await seedDay(openEmp, "2026-11-06", "09:00", null);
    const incomplete = await evaluateWorkday(db, openEmp, "2026-11-06").then(() => day(openEmp, "2026-11-06"));
    expect(incomplete.status).toBe("incomplete");
    expect((await admin.client.rpc("approve_attendance_day", { p_employee: openEmp, p_date: "2026-11-06" })).error).not.toBeNull();
    expect((await admin.client.rpc("reject_attendance_day", { p_employee: openEmp, p_date: "2026-11-06", p_reason: "No" })).error).not.toBeNull();

    await seedDay(emp, "2026-11-09", "10:00", "17:00");
    await evaluateWorkday(db, emp, "2026-11-09");
    expect((await admin.client.rpc("reject_attendance_day", { p_employee: emp, p_date: "2026-11-09", p_reason: "Not credible" })).error).toBeNull();
    expect(await day(emp, "2026-11-09")).toMatchObject({ status: "rejected" });
  });
});

/** The service client, but `before` runs once just ahead of the evaluation's write. */
function racing(before: () => Promise<void>) {
  let done = false;
  return new Proxy(db, {
    get(t, p) {
      if (p === "rpc") {
        return async (fn: string, args: Record<string, unknown>) => {
          if (fn === "record_attendance_evaluation" && !done) {
            done = true;
            await before();
          }
          return t.rpc(fn as never, args as never);
        };
      }
      const v = Reflect.get(t, p);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
}

describe("evaluation races", () => {
  it("an approval made while an evaluation runs is not overwritten", async () => {
    const date = "2026-11-10";
    await seedDay(emp, date, "09:31", "17:00");
    const slow = racing(async () => {
      expect(await evaluateWorkday(db, emp, date)).toBe(true); // a second tick finishes first
      expect((await admin.client.rpc("approve_attendance_day", { p_employee: emp, p_date: date })).error).toBeNull();
    });
    expect(await evaluateWorkday(slow, emp, date)).toBe(false);
    const d = await day(emp, date);
    expect(d).toMatchObject({ status: "approved", needs_evaluation: false });
    expect(await versions(emp, date)).toHaveLength(1);
    expect(await official(emp, date)).toMatchObject({ id: d.current_version_id, approval_mode: "manual" });
  });

  it("a punch during an evaluation leaves the day flagged, and a throw does too", async () => {
    const date = "2026-11-11";
    await seedDay(emp, date, "09:00", "17:00");
    const slow = racing(async () => {
      await db.from("attendance_days").update({ needs_evaluation: true }).eq("employee_id", emp).eq("work_date", date);
    });
    expect(await evaluateWorkday(slow, emp, date)).toBe(false);
    expect(await day(emp, date)).toMatchObject({ needs_evaluation: true, current_version_id: null });

    const broken = racing(async () => {
      throw new Error("network down");
    });
    await expect(evaluateWorkday(broken, emp, date)).rejects.toThrow("network down");
    expect((await day(emp, date)).needs_evaluation).toBe(true);
    expect(await evaluateWorkday(db, emp, date)).toBe(true);
    expect(await day(emp, date)).toMatchObject({ status: "approved", needs_evaluation: false });
  });
});

describe("unavailable but worked", () => {
  it("fails coverage and goes to pending_review", async () => {
    const date = "2026-11-12";
    const { data: sub } = await db.from("availability_submissions")
      .insert({ employee_id: emp, period_start: date, period_end: date, entry_tz: tz, status: "approved", reviewed_at: new Date().toISOString() }).select("id").single();
    await db.from("availability_windows").insert({ submission_id: sub!.id, work_date: date, unavailable: true });
    await db.from("shifts").insert({ employee_id: emp, work_date: date, clock_on_at: at(date, "09:00"), clock_off_at: at(date, "17:00"), original_clock_on_at: at(date, "09:00") });
    await db.from("attendance_days").upsert({ employee_id: emp, work_date: date, needs_evaluation: true });
    await evaluateWorkday(db, emp, date);
    expect(await day(emp, date)).toMatchObject({ status: "pending_review" });
    const v = (await versions(emp, date)).at(-1)!;
    expect(v.rule_results).toContainEqual({ rule: "coverage", passed: false, detail: "Worked on a day marked unavailable" });
  });
});

describe("flag_missing_clock_offs", () => {
  it("marks the day of an old open shift incomplete without a clock-off", async () => {
    const date = "2026-11-06"; // openEmp's open shift from above
    // evaluateDay said incomplete too; reset to in_progress so the sweep does the work.
    await db.from("attendance_days").update({ status: "in_progress", needs_evaluation: false }).eq("employee_id", openEmp).eq("work_date", date);
    const { data, error } = await db.rpc("flag_missing_clock_offs");
    expect(error).toBeNull();
    expect(data).toBeGreaterThanOrEqual(1);
    expect(await day(openEmp, date)).toMatchObject({ status: "incomplete" });
    const shift = (await db.from("shifts").select("clock_off_at").eq("employee_id", openEmp).eq("work_date", date).single()).data!;
    expect(shift.clock_off_at).toBeNull();
  });
});
