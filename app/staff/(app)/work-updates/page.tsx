import type { Metadata } from "next";
import Link from "next/link";
import { History } from "@/components/work-updates/history";
import { WorkUpdateForm } from "@/components/work-updates/work-update-form";
import { requireEmployee } from "@/lib/auth/guards";
import { getReportingTz } from "@/lib/settings/reporting-tz";
import { createServerSupabase } from "@/lib/supabase/server";
import { workDateFor } from "@/lib/time/work-date";

export const metadata: Metadata = { title: "Work Updates" };

export default async function StaffWorkUpdatesPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const user = await requireEmployee();
  const supabase = await createServerSupabase();
  const today = workDateFor(new Date(), await getReportingTz());
  const { date } = await searchParams;
  const workDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : today;

  const { data: emp } = await supabase.from("employees").select("engagement_type").eq("id", user.id).maybeSingle();
  const [{ data: u }, { data: recent }, { data: open }] = await Promise.all([
    supabase
      .from("work_updates")
      .select(
        "id, status, drive_status, summary, links, review_note, work_update_attachments(id, file_name, drive_file_id), work_update_revisions(id, summary, created_at), work_update_tasks(task_id, tasks(id, title))",
      )
      .eq("employee_id", user.id)
      .eq("work_date", workDate)
      .maybeSingle(),
    supabase
      .from("work_updates")
      .select("work_date, status")
      .eq("employee_id", user.id)
      .order("work_date", { ascending: false })
      .limit(14),
    // RLS limits this to the user's own and their department's tasks.
    supabase.from("tasks").select("id, title").neq("status", "completed").order("due_date", { nullsFirst: false }).limit(200),
  ]);
  const linked = (u?.work_update_tasks ?? []).flatMap((l) => (l.tasks ? [l.tasks] : []));
  const tasks = [...linked, ...(open ?? []).filter((t) => !linked.some((l) => l.id === t.id))];

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Work Updates</h1>
      <form className="flex items-end gap-2 text-sm" method="get">
        <label className="grid gap-1.5">
          Work date
          <input type="date" name="date" defaultValue={workDate} className="h-8 rounded-lg border border-input bg-transparent px-2.5" />
        </label>
        <button className="h-8 rounded-lg border px-3" type="submit">Go</button>
      </form>
      <WorkUpdateForm
        key={workDate}
        workDate={workDate}
        tasks={tasks}
        update={
          u
            ? {
                id: u.id,
                status: u.status,
                driveStatus: u.drive_status,
                summary: u.summary,
                links: Array.isArray(u.links) ? u.links.filter((l): l is string => typeof l === "string") : [],
                reviewNote: u.review_note,
                attachments: u.work_update_attachments.map((a) => ({ id: a.id, fileName: a.file_name, inDrive: !!a.drive_file_id })),
                taskIds: u.work_update_tasks.map((l) => l.task_id),
              }
            : null
        }
      />
      {u && emp?.engagement_type === "contractor" ? (
        <Link className="w-fit text-sm underline-offset-4 hover:underline" href={`/profile?ip=${u.id}#compliance`}>
          Add to IP register
        </Link>
      ) : null}
      <History
        recent={(recent ?? []).map((r) => ({ workDate: r.work_date, status: r.status }))}
        revisions={(u?.work_update_revisions ?? [])
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((r) => ({ id: r.id, createdAt: r.created_at, summary: r.summary }))}
      />
    </div>
  );
}
