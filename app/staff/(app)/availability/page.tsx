import type { Metadata } from "next";
import Link from "next/link";
import { SubmissionStatus } from "@/components/availability/submission-status";
import { WeekGrid } from "@/components/availability/week-grid";
import { submitAvailability } from "@/lib/availability/actions";
import { getMyAvailability } from "@/lib/availability/queries";
import { requireEmployee } from "@/lib/auth/guards";
import { formatInZone, zoneShortLabel } from "@/lib/time/zones";

export const metadata: Metadata = { title: "Availability" };

const DAY_MS = 86400000;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const label = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function mondayOf(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

export default async function StaffAvailabilityPage({ searchParams }: { searchParams: Promise<{ week?: string; request?: string }> }) {
  const user = await requireEmployee();
  const { week, request } = await searchParams;
  const { submissions, openRequests } = await getMyAvailability(user.id);

  const chosen = openRequests.find((r) => r.id === request) ?? (week ? undefined : openRequests[0]);
  const valid = week && /^\d{4}-\d{2}-\d{2}$/.test(week) && !Number.isNaN(Date.parse(week));
  const start = chosen?.periodStart ?? mondayOf(valid ? week : formatInZone(new Date(), user.displayTz, "yyyy-MM-dd"));
  const length = chosen ? 14 : 7;
  const dates = Array.from({ length }, (_, i) => addDays(start, i));
  const end = dates[length - 1]!;

  const current = submissions.find((s) => s.periodStart === start && s.periodEnd === end);
  const latest = submissions[0];
  const hasApproved = submissions.some((s) => s.status === "approved");

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight">Availability</h1>
        <p className="text-sm text-muted-foreground">Your approved availability stays active until a new one is approved.</p>
      </div>

      {openRequests.length ? (
        <div role="status" className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <p className="font-medium">Availability requested</p>
          <ul className="mt-1 flex flex-col gap-1">
            {openRequests.map((r) => (
              <li key={r.id}>
                <Link className="underline" href={`/availability?request=${r.id}`}>{label(r.periodStart)} to {label(r.periodEnd)}</Link>
                {r.message ? <span className="text-muted-foreground"> — {r.message}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-medium">{label(start)} to {label(end)}</h2>
        <SubmissionStatus status={current?.status ?? "not_submitted"} reason={current?.reviewReason} />
      </div>
      {!chosen ? (
        <nav aria-label="Week" className="flex gap-3 text-sm">
          <Link className="underline" href={`/availability?week=${addDays(start, -7)}`}>Previous week</Link>
          <Link className="underline" href={`/availability?week=${addDays(start, 7)}`}>Next week</Link>
        </nav>
      ) : null}
      {current && hasApproved && current.status !== "approved" ? (
        <p className="text-sm text-muted-foreground">Submitting again sends a change request for this period.</p>
      ) : null}

      <WeekGrid key={`${start}-${length}-${current?.id ?? "none"}`} dates={dates} labels={dates.map(label)} entryTz={user.displayTz}
        zoneLabel={zoneShortLabel(user.displayTz)} requestId={chosen?.id ?? null}
        initial={current?.days ?? []} previous={latest ? { periodStart: latest.periodStart, days: latest.days } : null}
        submit={submitAvailability} />

      {submissions.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-medium">Your submissions</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {submissions.slice(0, 10).map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2">
                <span>{label(s.periodStart)} to {label(s.periodEnd)}</span>
                <SubmissionStatus status={s.status} reason={s.reviewReason} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
