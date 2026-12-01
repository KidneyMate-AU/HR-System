import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { NewRequestForm } from "@/components/requests/new-request-form";
import { RequestThread } from "@/components/requests/request-thread";
import { requireEmployee } from "@/lib/auth/guards";
import { getRequest, getRequestThread, listRequests } from "@/lib/requests/queries";
import { REQUEST_STATUS_LABELS, typeLabel } from "@/lib/requests/schema";
import { createServerSupabase } from "@/lib/supabase/server";
import { zoneShortLabel } from "@/lib/time/zones";

export const metadata: Metadata = { title: "Requests" };

export default async function StaffRequestsPage({ searchParams }: { searchParams: Promise<{ id?: string | string[] }> }) {
  const user = await requireEmployee();
  const { id } = await searchParams;
  const requests = await listRequests();
  const { data: me } = await (await createServerSupabase()).from("employees").select("engagement_type").eq("id", user.id).maybeSingle();
  const engagement = me?.engagement_type ?? "employee";
  const selected = typeof id === "string" && z.uuid().safeParse(id).success ? await getRequest(id) : null;
  const thread = selected ? await getRequestThread(selected.id) : null;

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <h1 className="text-xl font-semibold tracking-tight">Requests</h1>
      {selected && thread ? <RequestThread request={selected} {...thread} isAdmin={false} /> : <NewRequestForm zone={zoneShortLabel(user.displayTz)} engagement={engagement} />}
      {requests.length === 0 ? <p className="text-sm text-muted-foreground">You haven&apos;t made any requests.</p> : (
        <ul className="divide-y rounded-lg border">
          {requests.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 p-3 text-sm">
              <Link href={`/requests?id=${r.id}`} className="font-medium underline-offset-2 hover:underline">{r.subject}</Link>
              <span className="text-xs text-muted-foreground">{typeLabel(r.type, r.engagement)} · {REQUEST_STATUS_LABELS[r.status]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
