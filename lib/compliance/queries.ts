import "server-only";
import type { Tables } from "@/lib/database.types";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

// Contractors have no column grant on notes / justification; admin pages pass admin=true (the page has already checked the role).
const clientFor = (admin: boolean) => (admin ? createAdminSupabase() : createServerSupabase());
const CHECK_COLS = "id, employee_id, item, status, evidence_document_version_id, confirmed_by, reviewed_at, expires_on, updated_at";
const ACCESS_COLS = "id, employee_id, system, system_label, permission_level, production_patient_data, granted_by, granted_on, revoked_by, revoked_on";
import { ITEMS, TOPIC_LABELS, type AccessRow, type AssessmentRow, type ChecklistRow, type IpRow, type OrgTopic } from "./types";

/** All 11 items, with defaults for ones with no row yet. RLS scopes the read. */
export async function loadChecklist(employeeId: string, admin = false): Promise<ChecklistRow[]> {
  const db = await clientFor(admin);
  const { data, error } = await db.from("compliance_items").select(admin ? "*" : CHECK_COLS).eq("employee_id", employeeId).returns<Tables<"compliance_items">[]>();
  if (error) throw new Error(`Could not load the checklist: ${error.message}`);
  const byItem = new Map(data.map((r) => [r.item, r]));
  return ITEMS.map((item) => {
    const r = byItem.get(item);
    return {
      item,
      status: r?.status ?? "pending",
      notes: r?.notes ?? "",
      expiresOn: r?.expires_on ?? "",
      evidenceVersionId: r?.evidence_document_version_id ?? null,
      confirmedBy: r?.confirmed_by ?? null,
      reviewedAt: r?.reviewed_at ?? null,
    };
  });
}

export async function loadIpRegister(employeeId: string): Promise<IpRow[]> {
  const db = await createServerSupabase();
  const { data, error } = await db.from("ip_contributions").select("*").eq("employee_id", employeeId)
    .order("contributed_on", { ascending: false });
  if (error) throw new Error(`Could not load the IP register: ${error.message}`);
  return data.map((r) => ({
    id: r.id,
    contributedOn: r.contributed_on,
    project: r.project,
    component: r.component,
    description: r.description,
    references: r.references,
    preExistingIp: r.pre_existing_ip ?? "",
    thirdPartyMaterials: r.third_party_materials ?? "",
    taskId: r.task_id,
    workUpdateId: r.work_update_id,
    reviewedAt: r.reviewed_at,
    reviewNote: r.review_note ?? "",
  }));
}

export async function loadAccessRegister(employeeId: string, admin = false): Promise<AccessRow[]> {
  const db = await clientFor(admin);
  const { data, error } = await db.from("access_grants").select(admin ? "*" : ACCESS_COLS).eq("employee_id", employeeId)
    .order("granted_on", { ascending: false }).returns<Tables<"access_grants">[]>();
  if (error) throw new Error(`Could not load the access register: ${error.message}`);
  return data.map((r) => ({
    id: r.id,
    system: r.system,
    systemLabel: r.system_label ?? "",
    permissionLevel: r.permission_level ?? "",
    productionPatientData: r.production_patient_data,
    justification: r.justification ?? "",
    grantedOn: r.granted_on,
    revokedOn: r.revoked_on,
    notes: r.notes ?? "",
  }));
}

/** Admin only (RLS returns nothing for anyone else). */
export async function loadAssessments(): Promise<AssessmentRow[]> {
  const db = await createServerSupabase();
  const { data, error } = await db.from("org_compliance_assessments").select("*");
  if (error) throw new Error(`Could not load assessments: ${error.message}`);
  const byTopic = new Map(data.map((r) => [r.topic, r]));
  return (Object.keys(TOPIC_LABELS) as OrgTopic[]).map((topic) => {
    const r = byTopic.get(topic);
    return { topic, status: r?.status ?? "pending", notes: r?.notes ?? "", reviewedAt: r?.reviewed_at ?? null };
  });
}
