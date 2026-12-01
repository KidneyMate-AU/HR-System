import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { RequestThread } from "@/components/requests/request-thread";
import { getDayDetail } from "@/lib/attendance/admin-queries";
import { requireAdmin } from "@/lib/auth/guards";
import { getRequest, getRequestThread, listRequests } from "@/lib/requests/queries";
import { REQUEST_STATUS_LABELS, REQUEST_STATUSES, typeLabel } from "@/lib/requests/schema";

export const metadata: Metadata = { title: "Requests" };
type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

export default async function AdminRequestsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireAdmin();
  const p = await searchParams;
  const status = REQUEST_STATUSES.find((s) => s === first(p.status));
  const requests = await listRequests({ status });
  const id = first(p.id);
  const selected = id && z.uuid().safeParse(id).success ? await getRequest(id) : null;
  const thread = selected ? await getRequestThread(selected.id) : null;

  const day = selected?.type === "attendance_correction" && selected.workDate
    ? await getDayDetail(selected.employeeId, selected.workDate, user.displayTz) : null;
  const recorded = selected?.type === "attendance_correction" ? { shifts: day?.shifts ?? [], tz: user.displayTz } : undefined;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Requests</h1>
      <form className="flex items-end gap-2" aria-label="Filter requests">
        <select name="status" defaultValue={status ?? ""} aria-label="Status" className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30">
          <option value="">All statuses</option>
          {REQUEST_STATUSES.map((s) => <option key={s} value={s}>{REQUEST_STATUS_LABELS[s]}</option>)}
        </select>
        <button type="submit" className="h-8 rounded-lg border px-3 text-sm">Filter</button>
      </form>
      {requests.length === 0 ? <p className="text-sm text-muted-foreground">No requests match.</p> : (
        <ul className="divide-y rounded-lg border">
          {requests.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <Link href={`/requests?id=${r.id}`} className="font-medium underline-offset-2 hover:underline">{r.subject}</Link>
              <span className="text-xs text-muted-foreground">{r.employeeName} · {typeLabel(r.type, r.engagement)} · {REQUEST_STATUS_LABELS[r.status]}</span>
            </li>
          ))}
        </ul>
      )}
      {selected && thread ? <RequestThread request={selected} {...thread} isAdmin recorded={recorded} /> : null}
    </div>
  );
}
