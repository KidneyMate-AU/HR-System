import type { Metadata } from "next";
import { PunchPanel } from "@/components/attendance/punch-panel";
import Link from "next/link";
import { LiveClock } from "@/components/shell/live-clock";
import { getAttendanceSnapshot } from "@/lib/attendance/queries";
import { requireEmployee } from "@/lib/auth/guards";
import { getMyOnboardingState } from "@/lib/onboarding/queries";
import { embeddedDepartmentName } from "@/lib/settings/department-name";
import { createServerSupabase } from "@/lib/supabase/server";
import { formatInZone } from "@/lib/time/zones";
import { LOOKBACK_DAYS, minusDays, outstandingWorkDates } from "@/lib/work-updates/outstanding";

export const metadata: Metadata = { title: "Home" };

function greeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default async function StaffHomePage() {
  const user = await requireEmployee();
  const supabase = await createServerSupabase();
  const { data: emp, error } = await supabase
    .from("employees")
    .select("employee_code, job_title, departments(name)")
    .eq("id", user.id)
    .maybeSingle();

  const awaitingReview = user.status === "onboarding" && !!(await getMyOnboardingState(user.id)).submittedAt;

  const snap = await getAttendanceSnapshot(user.id);
  const from = minusDays(snap.today, LOOKBACK_DAYS);
  const [shifts, days, wus] = await Promise.all([
    supabase.from("shifts").select("work_date").eq("employee_id", user.id).not("clock_off_at", "is", null).gte("work_date", from),
    supabase.from("attendance_days").select("work_date").eq("employee_id", user.id).eq("status", "approved").gte("work_date", from),
    supabase.from("work_updates").select("work_date, status").eq("employee_id", user.id).gte("work_date", from),
  ]);
  const outstanding = outstandingWorkDates({
    today: snap.today,
    workedDates: (shifts.data ?? []).map((r) => r.work_date),
    approvedDates: (days.data ?? []).map((r) => r.work_date),
    updates: (wus.data ?? []).map((r) => ({ workDate: r.work_date, status: r.status })),
  });

  const now = new Date();
  const hour = Number(formatInZone(now, user.displayTz, "H"));
  const firstName = user.fullName.trim().split(/\s+/)[0] || user.fullName;

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight">
          {greeting(hour)}, {firstName}
        </h1>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>{formatInZone(now, user.displayTz, "EEEE, d MMMM yyyy")}</span>
          <LiveClock timeZone={user.displayTz} showZone />
        </p>
      </div>
      <PunchPanel state={snap.state} netMs={snap.netMs} breakMs={snap.breakMs} outstanding={snap.outstanding} shiftDate={snap.workDate !== snap.today ? snap.workDate : undefined} />
      <p className="text-sm">
        <span className="text-muted-foreground">Today&apos;s availability: </span>
        {snap.todayWindows.length
          ? snap.todayWindows.map((w) => `${formatInZone(new Date(w.startsAt), user.displayTz, "h:mm a")} to ${formatInZone(new Date(w.endsAt), user.displayTz, "h:mm a")}`).join(", ")
          : "None approved"}
      </p>
      {awaitingReview ? (
        <p role="status" className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          Your onboarding details have been submitted and are awaiting review.
        </p>
      ) : null}
      {user.status === "active" && outstanding.length ? (
        <section aria-labelledby="wu-h" className="rounded-lg border p-3 text-sm">
          <h2 id="wu-h" className="mb-1 font-medium">Work updates to do</h2>
          <ul>
            {outstanding.map((o) => (
              <li key={o.date}>
                <Link className="underline-offset-4 hover:underline" href={`/work-updates?date=${o.date}`}>
                  {o.date}
                </Link>{" "}
                ({o.label})
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {error || !emp ? (
        <p role="alert" className="text-sm text-muted-foreground">
          Your employee record isn&apos;t available yet. Please contact your administrator.
        </p>
      ) : (
        <dl className="grid grid-cols-1 gap-3 rounded-lg border p-3 text-sm sm:grid-cols-3">
          <Item label="Job title" value={emp.job_title} />
          <Item label="Department" value={embeddedDepartmentName(emp.departments)} />
          <Item label="Employee ID" value={emp.employee_code} />
        </dl>
      )}
    </div>
  );
}

function Item({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value || "—"}</dd>
    </div>
  );
}
