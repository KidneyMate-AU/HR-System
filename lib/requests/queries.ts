import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { isSupportedTimeZone, type SupportedTimeZone } from "@/lib/time/zones";
import type { EngagementType } from "@/lib/terms";
import type { RequestStatus, RequestType } from "./schema";

export type RequestRow = {
  id: string;
  employeeId: string;
  employeeName: string;
  /** The requester's display zone: claimed times were entered, and are shown, in it. */
  employeeTz: SupportedTimeZone;
  type: RequestType;
  engagement: EngagementType;
  subject: string;
  body: string;
  workDate: string | null;
  requestedStart: string | null;
  requestedEnd: string | null;
  claimedMinutes: number | null;
  status: RequestStatus;
  createdAt: string;
  updatedAt: string;
};
export type RequestMessage = { id: string; authorName: string; body: string; createdAt: string };
export type RequestAttachment = { id: string; fileName: string; sizeBytes: number; createdAt: string };

const COLUMNS = "id, employee_id, type, subject, body, work_date, requested_start, requested_end, claimed_minutes, status, created_at, updated_at";

async function people(ids: string[]) {
  const { data } = await createAdminSupabase().from("app_users").select("id, full_name, display_tz").in("id", [...new Set(ids)]);
  return new Map((data ?? []).map((p) => [p.id, p]));
}
const names = async (ids: string[]) => new Map([...(await people(ids))].map(([id, p]) => [id, p.full_name]));

/** Requests the signed-in user's RLS lets them see: their own, or all for admins. */
export async function listRequests(filter: { status?: RequestStatus } = {}): Promise<RequestRow[]> {
  let q = (await createServerSupabase()).from("requests").select(COLUMNS).order("updated_at", { ascending: false }).limit(300);
  if (filter.status) q = q.eq("status", filter.status);
  const { data, error } = await q;
  if (error) throw new Error(`Could not load requests: ${error.message}`);
  return withNames(data);
}

export async function getRequest(id: string): Promise<RequestRow | null> {
  const { data, error } = await (await createServerSupabase()).from("requests").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load the request: ${error.message}`);
  return data ? (await withNames([data]))[0]! : null;
}

async function withNames(rows: Array<Record<string, unknown>>): Promise<RequestRow[]> {
  const ids = rows.map((r) => r.employee_id as string);
  const who = await people(ids);
  const { data: eng } = await createAdminSupabase().from("employees").select("id, engagement_type").in("id", [...new Set(ids)]);
  const engagement = new Map((eng ?? []).map((e) => [e.id, e.engagement_type]));
  return rows.map((r) => {
    const p = who.get(r.employee_id as string);
    return {
    id: r.id as string,
    employeeId: r.employee_id as string,
    employeeName: p?.full_name ?? "Unknown",
    employeeTz: isSupportedTimeZone(p?.display_tz) ? p.display_tz : "Asia/Dhaka",
    type: r.type as RequestType,
    engagement: engagement.get(r.employee_id as string) ?? "employee",
    subject: r.subject as string,
    body: r.body as string,
    workDate: r.work_date as string | null,
    requestedStart: r.requested_start as string | null,
    requestedEnd: r.requested_end as string | null,
    claimedMinutes: r.claimed_minutes as number | null,
    status: r.status as RequestStatus,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    };
  });
}

export async function getRequestThread(requestId: string): Promise<{ messages: RequestMessage[]; attachments: RequestAttachment[] }> {
  const db = await createServerSupabase();
  const [m, a] = await Promise.all([
    db.from("request_messages").select("id, author_id, body, created_at").eq("request_id", requestId).order("created_at"),
    db.from("request_attachments").select("id, file_name, size_bytes, created_at").eq("request_id", requestId).order("created_at"),
  ]);
  if (m.error || a.error) throw new Error("Could not load the request thread.");
  const name = await names(m.data.map((x) => x.author_id));
  return {
    messages: m.data.map((x) => ({ id: x.id, authorName: name.get(x.author_id) ?? "Someone", body: x.body, createdAt: x.created_at })),
    attachments: a.data.map((x) => ({ id: x.id, fileName: x.file_name, sizeBytes: x.size_bytes, createdAt: x.created_at })),
  };
}
