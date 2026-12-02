import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2Icon, CircleDashedIcon, ClockIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { isEmailConfigured } from "@/lib/email/send";
import { configuredPurposes } from "@/lib/discord/webhooks";
import { connectionStatus } from "@/lib/drive/connect";
import { requireAdmin } from "@/lib/auth/guards";
import { getOverviewCounts } from "@/lib/attendance/admin-queries";
import { getActionCounts } from "@/lib/onboarding/queries";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Overview" };

type Row = { label: string; href?: string; detail: string; state: "done" | "todo" | "waiting" };

const integration = (label: string, detail: string | null, state: Row["state"] = "done"): Row => ({
  label,
  href: "/settings?tab=integrations",
  detail: detail ?? "Awaiting configuration",
  state: detail ? state : "waiting",
});

export default async function AdminOverviewPage() {
  await requireAdmin();
  const supabase = await createServerSupabase();
  const [actions, live, [org, depts], drive, discord] = await Promise.all([
    getActionCounts().catch(() => null),
    getOverviewCounts().catch(() => null),
    Promise.all([
    supabase.from("org_settings").select("legal_name, signatory_name").maybeSingle(),
    supabase.from("departments").select("id", { count: "exact", head: true }).is("archived_at", null),
    ]),
    connectionStatus().catch(() => null),
    configuredPurposes().catch(() => null),
  ]);
  const actionRows = actions && live
    ? [
        { label: `Attendance exceptions (${live.exceptions})`, href: "/approvals", n: live.exceptions },
        { label: `Onboarding awaiting review (${actions.awaitingReview})`, href: "/employees?status=onboarding", n: actions.awaitingReview },
        { label: `Invited, not yet activated (${actions.invited})`, href: "/employees?status=invited", n: actions.invited },
      ].filter((r) => r.n > 0)
    : null;

  const loadFailed = !!org.error || !!depts.error;
  const orgDone = !!org.data?.legal_name?.trim() && !!org.data?.signatory_name?.trim();
  const deptCount = depts.count ?? 0;

  const rows: Row[] = [
    {
      label: "Organisation details",
      href: "/settings",
      detail: orgDone ? "Legal name and signatory set" : "Legal name and signatory needed",
      state: orgDone ? "done" : "todo",
    },
    {
      label: "Departments",
      href: "/settings?tab=departments",
      detail: deptCount > 0 ? `${deptCount} active` : "Add at least one department",
      state: deptCount > 0 ? "done" : "todo",
    },
    drive?.connected
      ? integration("Google Drive", "Connected")
      : integration("Google Drive", drive?.configured ? "Connect a Google account" : null, "todo"),
    integration("Resend", isEmailConfigured() ? "Configured" : null),
    integration("Discord", discord?.length ? `${discord.length} of 4 channels set` : null),
  ];

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Overview</h1>
      <section aria-labelledby="action-required" className="flex flex-col gap-2">
        <h2 id="action-required" className="text-sm font-medium text-muted-foreground">
          Action required
        </h2>
        {actionRows === null ? (
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t load this list. Refresh to try again.
          </p>
        ) : actionRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing needs your attention.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {actionRows.map((r) => (
              <li key={r.href}>
                <Link
                  href={r.href}
                  className="flex items-center gap-3 px-3 py-2.5 text-sm font-medium outline-none hover:bg-muted/50 focus-visible:bg-muted/50"
                >
                  {r.label}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {live ? (
        <p className="text-sm text-muted-foreground">
          <Link href="/attendance" className="underline">Working now: {live.working}. On break: {live.onBreak}.</Link>
        </p>
      ) : null}
      <section aria-labelledby="setup-status" className="flex flex-col gap-2">
        <h2 id="setup-status" className="text-sm font-medium text-muted-foreground">
          Setup status
        </h2>
        {loadFailed ? (
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t load setup status. Refresh to try again.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {rows.map((row) => {
              const content = (
                <>
                  {row.state === "done" ? (
                    <CheckCircle2Icon aria-hidden className="size-4 text-primary" />
                  ) : row.state === "todo" ? (
                    <CircleDashedIcon aria-hidden className="size-4 text-muted-foreground" />
                  ) : (
                    <ClockIcon aria-hidden className="size-4 text-muted-foreground" />
                  )}
                  <span className="font-medium">{row.label}</span>
                  <span className="ml-auto flex items-center gap-2 text-muted-foreground">
                    {row.detail}
                    {row.state === "done" ? <Badge variant="secondary">Done</Badge> : null}
                  </span>
                </>
              );
              return (
                <li key={row.label}>
                  {row.href ? (
                    <Link
                      href={row.href}
                      className="flex items-center gap-3 px-3 py-2.5 text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted/50"
                    >
                      {content}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 px-3 py-2.5 text-sm">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
