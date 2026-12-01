import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as tick } from "@/app/api/cron/tick/route";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { attendanceReviewed, availabilityDecided, availabilityRequested, availabilitySubmitted } from "@/lib/notifications/events";
import { zonedTimeToUtc } from "@/lib/time/work-date";
import { isSupportedTimeZone, type SupportedTimeZone } from "@/lib/time/zones";
import { seededAdminClient } from "../support/admin-client";
import { deleteEmployees } from "../support/cleanup";
import { localServiceClient } from "../support/local-supabase";

// The tick's other parts are not under test and would touch shared queues.
vi.mock("@/lib/outbox/drain", () => ({ drainOutbox: async () => ({ sent: 0 }) }));
vi.mock("@/lib/drive/sync", () => ({ drainDriveJobs: async () => ({ done: 0 }) }));

const db = localServiceClient();
const tag = randomUUID().slice(0, 8);
const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:55322/postgres";
let admin: Awaited<ReturnType<typeof seededAdminClient>>;
let tz: SupportedTimeZone;
let emp: string;
const employees: string[] = [];

const count = async (userId: string, dedupe: string) =>
  (await db.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("dedupe_key", dedupe)).count;
const at = (date: string, time: string) => zonedTimeToUtc(date, time, tz).toISOString();

beforeAll(async () => {
  process.env.CRON_SECRET = `cron-${tag}`;
  admin = await seededAdminClient();
  const { data } = await db.from("org_settings").select("reporting_tz").single();
  if (!isSupportedTimeZone(data?.reporting_tz)) throw new Error("no reporting tz");
  tz = data.reporting_tz;
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const res = await createEmployeeRecord(
    db,
    { fullName: "Integ A", email: `zzinteg.${tag}@kidneymate.test`, employeeCode: `ZI-${tag}`.toUpperCase(), jobTitle: "Test", departmentId: dept!.id, startDate: "2026-11-01" },
    admin.id,
  );
  if (!res.ok) throw new Error(res.error);
  emp = res.employeeId;
  employees.push(emp);
  await db.from("app_users").update({ status: "active" }).eq("id", emp);
});

afterAll(async () => {
  const ids = `'{${employees.join(",")}}'::uuid[]`;
  execFileSync("psql", [DB_URL, "-q", "-c", `set session_replication_role = replica;
    delete from public.notifications where dedupe_key like '%${tag}%';
    delete from public.breaks where shift_id in (select id from public.shifts where employee_id = any(${ids}));
    delete from public.shifts where employee_id = any(${ids});
    delete from public.attendance_days where employee_id = any(${ids});
    delete from public.attendance_day_versions where employee_id = any(${ids});
    delete from public.attendance_events where employee_id = any(${ids});`], { stdio: "pipe" });
  await deleteEmployees(db, employees);
});

describe("Phase 3 notifications", () => {
  it("creates each one once per dedupe key, to the right people", async () => {
    const rid = `req-${tag}`;
    await availabilityRequested(rid);
    await availabilityRequested(rid);
    expect(await count(emp, `availability-request:${rid}`)).toBe(1);
    expect(await count(admin.id, `availability-request:${rid}`)).toBe(0);

    const sid = `sub-${tag}`;
    await availabilitySubmitted(sid);
    await availabilitySubmitted(sid);
    expect(await count(admin.id, `availability-submitted:${sid}`)).toBe(1);
    expect(await count(emp, `availability-submitted:${sid}`)).toBe(0);

    const { data: sub } = await db.from("availability_submissions")
      .insert({ employee_id: emp, period_start: "2026-11-01", period_end: "2026-11-14", entry_tz: tz, status: "approved" }).select("id").single();
    await availabilityDecided(sub!.id, "approved");
    await availabilityDecided(sub!.id, "approved");
    expect(await count(emp, `availability-decision:${sub!.id}`)).toBe(1);
    await db.from("availability_submissions").delete().eq("id", sub!.id);

    const version = async () => {
      const { data: v, error } = await db.rpc("record_attendance_evaluation", {
        p_employee: emp, p_date: "2026-11-05", p_status: "pending_review", p_scheduled_min: 0, p_net_min: 0, p_break_min: 0, p_results: [],
        ...(await db.from("attendance_days").select("eval_generation, current_version_id").eq("employee_id", emp).eq("work_date", "2026-11-05").maybeSingle()
          .then(({ data: d }) => (d ? { p_expected_generation: d.eval_generation, p_expected_version: d.current_version_id ?? undefined } : {}))),
      });
      if (error || !v) throw error ?? new Error("not recorded");
      return v;
    };
    const v1 = await version();
    await attendanceReviewed(emp, "2026-11-05", "rejected");
    await attendanceReviewed(emp, "2026-11-05", "rejected");
    await attendanceReviewed(emp, "2026-11-05", "correction_requested");
    expect(await count(emp, `attendance:${emp}:2026-11-05:rejected:${v1}`)).toBe(1);
    expect(await count(emp, `attendance:${emp}:2026-11-05:correction_requested:${v1}`)).toBe(1);
    // A later review of the same day (a new version) notifies again.
    const v2 = await version();
    await attendanceReviewed(emp, "2026-11-05", "rejected");
    expect(await count(emp, `attendance:${emp}:2026-11-05:rejected:${v2}`)).toBe(1);
    // Cleanup of keys without the tag.
    await db.from("notifications").delete().like("dedupe_key", `attendance:${emp}:%`);
  });

  it("flag_missing_clock_offs notifies the person and the admins once per shift", async () => {
    const date = "2026-11-06";
    const { data: shift, error } = await db.from("shifts")
      .insert({ employee_id: emp, work_date: date, clock_on_at: at(date, "09:00"), original_clock_on_at: at(date, "09:00") }).select("id").single();
    if (error) throw error;
    await db.from("attendance_days").upsert({ employee_id: emp, work_date: date, status: "in_progress", needs_evaluation: false });
    const key = `missing-clock-off:${shift.id}`;
    await db.rpc("flag_missing_clock_offs");
    expect(await count(emp, key)).toBe(1);
    expect(await count(admin.id, key)).toBe(1);
    await db.from("attendance_days").update({ status: "in_progress" }).eq("employee_id", emp).eq("work_date", date);
    await db.rpc("flag_missing_clock_offs");
    expect(await count(emp, key)).toBe(1);
    expect(await count(admin.id, key)).toBe(1);
    const { data: n } = await db.from("notifications").select("title, link").eq("user_id", emp).eq("dedupe_key", key).single();
    expect(n).toEqual({ title: `Missing clock-off on ${date}`, link: "/attendance" });
    await db.from("notifications").delete().eq("dedupe_key", key);
  });
});

describe("flag_missing_clock_offs on a day already incomplete", () => {
  it("still notifies for its open shift, once", async () => {
    const date = "2026-11-07";
    const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
    const res = await createEmployeeRecord(
      db,
      { fullName: "Integ B", email: `zzintegb.${tag}@kidneymate.test`, employeeCode: `ZIB-${tag}`.toUpperCase(), jobTitle: "Test", departmentId: dept!.id, startDate: "2026-11-01" },
      admin.id,
    );
    if (!res.ok) throw new Error(res.error);
    const emp = res.employeeId; // one open shift per person: emp A already has one
    employees.push(emp);
    await db.from("app_users").update({ status: "active" }).eq("id", emp);
    const { data: shift, error } = await db.from("shifts")
      .insert({ employee_id: emp, work_date: date, clock_on_at: at(date, "09:00"), original_clock_on_at: at(date, "09:00") }).select("id").single();
    if (error) throw error;
    // An evaluation already marked the day incomplete, so the sweep has no status to change.
    await db.from("attendance_days").upsert({ employee_id: emp, work_date: date, status: "incomplete", needs_evaluation: false });
    const key = `missing-clock-off:${shift.id}`;
    await db.rpc("flag_missing_clock_offs");
    await db.rpc("flag_missing_clock_offs");
    expect(await count(emp, key)).toBe(1);
    expect(await count(admin.id, key)).toBe(1);
    await db.from("notifications").delete().eq("dedupe_key", key);
  });
});

describe("/api/cron/tick", () => {
  const call = (auth?: string) => tick(new NextRequest("http://localhost/api/cron/tick", { headers: auth ? { authorization: auth } : {} }));

  it("rejects a missing secret", async () => {
    expect((await call()).status).toBe(401);
  });

  it("evaluates a flagged attendance day", async () => {
    const date = "2026-10-30"; // before the open shift above
    const s = await db.from("shifts").insert({ employee_id: emp, work_date: date, clock_on_at: at(date, "09:00"), clock_off_at: at(date, "17:00"), original_clock_on_at: at(date, "09:00") });
    if (s.error) throw s.error;
    await db.from("attendance_days").upsert({ employee_id: emp, work_date: date, needs_evaluation: true });
    const res = await call(`Bearer ${process.env.CRON_SECRET}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.attendance.evaluated).toBeGreaterThanOrEqual(1);
    const { data: d } = await db.from("attendance_days").select("needs_evaluation, current_version_id").eq("employee_id", emp).eq("work_date", date).single();
    expect(d).toMatchObject({ needs_evaluation: false });
    expect(d!.current_version_id).not.toBeNull();
  });
});
