import "server-only";
import { cache } from "react";
import { requireAdmin, type AccountStatus } from "@/lib/auth/guards";
import type { Database } from "@/lib/database.types";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

type EmployeeRow = Database["public"]["Tables"]["employees"]["Row"];

export type EmployeeListFilter = {
  q?: string;
  /** Leaving it out lists everyone except archived accounts; "all" includes them. */
  status?: AccountStatus | "all";
  departmentId?: string;
  engagementType?: "employee" | "contractor";
};

export type EmployeeListRow = {
  id: string;
  employeeCode: string;
  fullName: string;
  preferredName: string | null;
  username: string;
  jobTitle: string;
  departmentName: string | null;
  status: AccountStatus;
  startDate: string;
  engagementType: "employee" | "contractor";
};

export type EmployeeProfile = EmployeeRow & {
  fullName: string;
  username: string;
  email: string | null;
  status: AccountStatus;
  statusBeforeSuspension: AccountStatus | null;
  discordLinked: boolean;
  department: { id: string; name: string; archivedAt: string | null } | null;
};

/** Longer queries are cut here: nobody's name or job title is this long. */
const MAX_QUERY_LENGTH = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `%q%` as a PostgREST double-quoted value. The LIKE wildcards % and _ (and the escape
 * character itself) are escaped so they match literally; the comma is escaped too, which
 * LIKE treats as a plain comma. Inside the quotes PostgREST reads a backslash as escaping
 * the next character, so every backslash and double quote is escaped once more.
 */
function ilikeValue(q: string): string {
  const like = q.trim().slice(0, MAX_QUERY_LENGTH).replace(/[\\%_,]/g, (c) => `\\${c}`);
  return `"%${like.replace(/[\\"]/g, (c) => `\\${c}`)}%"`;
}

function ilikeAny(columns: readonly string[], q: string): string {
  const value = ilikeValue(q);
  return columns.map((c) => `${c}.ilike.${value}`).join(",");
}

/**
 * The `or` filter on employees for a directory search: employee code, job title or
 * preferred name contains `q`, or the row is one of `matchingUserIds` (the accounts whose
 * name or username matched, from {@link buildUserSearchFilter}). PostgREST can't OR
 * across an embedded table, so the app_users half is a separate query.
 */
export function buildEmployeeSearchFilter(q: string, matchingUserIds: readonly string[] = []): string {
  const clauses = ilikeAny(["employee_code", "job_title", "preferred_name"], q);
  const ids = matchingUserIds.filter((id) => UUID.test(id));
  return ids.length ? `${clauses},id.in.(${ids.join(",")})` : clauses;
}

/** The `or` filter on app_users: full name or username contains `q`. */
export function buildUserSearchFilter(q: string): string {
  return ilikeAny(["full_name", "username"], q);
}

/** The employee directory, read with the admin's own client (RLS), sorted by name. */
export async function listEmployees(filter: EmployeeListFilter): Promise<EmployeeListRow[]> {
  await requireAdmin();
  const supabase = await createServerSupabase();
  const q = filter.q?.trim() ?? "";

  let query = supabase
    .from("employees")
    .select(
      "id, employee_code, engagement_type, preferred_name, job_title, start_date, department_id, departments(name), app_users!inner(full_name, username, status)",
    );

  if (filter.status === undefined) query = query.neq("app_users.status", "archived");
  else if (filter.status !== "all") query = query.eq("app_users.status", filter.status);
  if (filter.engagementType) query = query.eq("engagement_type", filter.engagementType);
  if (filter.departmentId) {
    if (!UUID.test(filter.departmentId)) return [];
    query = query.eq("department_id", filter.departmentId);
  }

  if (q) {
    const users = await supabase
      .from("app_users")
      .select("id")
      .eq("role", "employee")
      .or(buildUserSearchFilter(q));
    if (users.error) throw new Error(`Could not search employees: ${users.error.message}`);
    query = query.or(buildEmployeeSearchFilter(q, users.data.map((u) => u.id)));
  }

  const { data, error } = await query;
  if (error) throw new Error(`Could not load employees: ${error.message}`);

  return data
    .map((row) => ({
      id: row.id,
      employeeCode: row.employee_code,
      fullName: row.app_users.full_name,
      preferredName: row.preferred_name,
      username: row.app_users.username,
      jobTitle: row.job_title,
      departmentName: row.departments?.name ?? null,
      status: row.app_users.status,
      startDate: row.start_date,
      engagementType: row.engagement_type,
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, "en", { sensitivity: "base" }));
}

/**
 * One employee's full record, account status and department, or null when there is no
 * such employee. The email lives only in Supabase Auth, so it is read with the service
 * client, which this function only reaches after requireAdmin(). Cached per request, so
 * the page and its metadata share one lookup.
 */
export const getEmployeeProfile = cache(async (id: string): Promise<EmployeeProfile | null> => {
  await requireAdmin();
  if (!UUID.test(id)) return null;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("employees")
    .select(
      "*, departments(id, name, archived_at), app_users!inner(full_name, username, status, status_before_suspension, discord_user_id)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the employee: ${error.message}`);
  if (!data) return null;

  const { data: auth, error: authError } = await createAdminSupabase().auth.admin.getUserById(id);
  if (authError) console.error("Could not load the employee's email", authError.code ?? authError.status);

  const { departments, app_users: account, ...employee } = data;
  return {
    ...employee,
    fullName: account.full_name,
    username: account.username,
    email: auth?.user?.email ?? null,
    status: account.status,
    statusBeforeSuspension: account.status_before_suspension,
    discordLinked: !!account.discord_user_id,
    department: departments
      ? { id: departments.id, name: departments.name, archivedAt: departments.archived_at }
      : null,
  };
});
