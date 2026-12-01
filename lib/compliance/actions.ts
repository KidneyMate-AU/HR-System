"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { getCurrentAppUser, requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { activeAdminIds, notifyEach } from "@/lib/notifications/events";
import { notifyUser } from "@/lib/notifications/notify";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { ITEM_LABELS, SYSTEM_LABELS, TOPIC_LABELS } from "./types";

const GENERIC = "Something went wrong. Please try again.";
const uuid = z.uuid();
const status = z.enum(["pending", "completed", "requires_review", "not_applicable", "expired"]);
const item = z.enum(Object.keys(ITEM_LABELS) as [keyof typeof ITEM_LABELS]);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optText = (max: number) => z.string().trim().max(max).transform((v) => v || null);

function done(res: { error: { message: string; code?: string } | null }): ActionResult {
  if (res.error) {
    console.error("Compliance write failed:", res.error.code ?? res.error.message);
    return { ok: false, error: res.error.code === "23514" ? "Check the values and try again." : GENERIC };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

const itemInput = z.object({
  employeeId: uuid,
  item,
  status,
  notes: optText(2000),
  expiresOn: date.nullable().optional(),
});

/** Admin sets an item's status. Completing it records who confirmed. */
export async function saveComplianceItem(input: z.input<typeof itemInput>): Promise<ActionResult> {
  const admin = await requireAdmin();
  const p = itemInput.safeParse(input);
  if (!p.success) return { ok: false, error: GENERIC };
  const d = p.data;
  const db = await createServerSupabase();
  return done(
    await db.from("compliance_items").upsert(
      {
        employee_id: d.employeeId,
        item: d.item,
        status: d.status,
        notes: d.notes,
        expires_on: d.expiresOn || null,
        confirmed_by: d.status === "completed" ? admin.id : null,
        reviewed_at: new Date().toISOString(),
      },
      { onConflict: "employee_id,item" },
    ),
  );
}

/** Admin asks the contractor for evidence: the item goes to requires_review and they are told (title names no detail). */
export async function askContractor(employeeId: string, itemKey: string): Promise<ActionResult> {
  await requireAdmin();
  const p = z.object({ employeeId: uuid, item }).safeParse({ employeeId, item: itemKey });
  if (!p.success) return { ok: false, error: GENERIC };
  const db = await createServerSupabase();
  const res = done(
    await db.from("compliance_items").upsert(
      { employee_id: p.data.employeeId, item: p.data.item, status: "requires_review", evidence_document_version_id: null, confirmed_by: null },
      { onConflict: "employee_id,item" },
    ),
  );
  if (!res.ok) return res;
  const service = createAdminSupabase();
  const [{ data: org }, { data: user }] = await Promise.all([
    service.from("org_settings").select("org_name").maybeSingle(),
    service.from("app_users").select("full_name").eq("id", p.data.employeeId).maybeSingle(),
  ]);
  const origin = (process.env.NEXT_PUBLIC_STAFF_ORIGIN ?? "").replace(/\/+$/, "");
  await notifyUser(p.data.employeeId, {
    kind: "compliance_requested",
    title: "Action requested on your profile",
    link: "/profile",
    dedupeKey: `compliance:${p.data.employeeId}:${p.data.item}:${Date.now()}`,
    email: {
      templateKey: "compliance_item_requested",
      values: { employee_name: user?.full_name ?? "", org_name: org?.org_name ?? "", profile_link: `${origin}/profile` },
    },
  }).catch((e) => console.error("Could not notify the contractor:", e));
  return res;
}

/** The contractor answers a request by linking an uploaded evidence file (the upload already stored it). */
export async function attachComplianceEvidence(itemKey: string, versionId: string): Promise<ActionResult> {
  const user = await requireEmployee();
  const p = z.object({ item, versionId: uuid }).safeParse({ item: itemKey, versionId });
  if (!p.success) return { ok: false, error: GENERIC };
  const db = await createServerSupabase();
  const { error } = await db.rpc("submit_compliance_evidence", { p_item: p.data.item, p_version: p.data.versionId });
  if (error) return { ok: false, error: error.code === "42501" ? "That item isn't waiting for evidence." : GENERIC };
  await notifyEach(await activeAdminIds(), {
    kind: "compliance_evidence",
    title: "Evidence submitted",
    link: `/employees/${user.id}?tab=compliance`,
    dedupeKey: `compliance-evidence:${versionId}`,
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

const topicInput = z.object({
  topic: z.enum(Object.keys(TOPIC_LABELS) as [keyof typeof TOPIC_LABELS]),
  status,
  notes: optText(4000),
});
export async function saveAssessment(input: z.input<typeof topicInput>): Promise<ActionResult> {
  const admin = await requireAdmin();
  const p = topicInput.safeParse(input);
  if (!p.success) return { ok: false, error: GENERIC };
  const db = await createServerSupabase();
  return done(
    await db.from("org_compliance_assessments").upsert({
      topic: p.data.topic, status: p.data.status, notes: p.data.notes, reviewed_by: admin.id, reviewed_at: new Date().toISOString(),
    }),
  );
}

const ipInput = z.object({
  id: uuid.optional(),
  employeeId: uuid,
  contributedOn: date,
  project: z.string().trim().min(1).max(200),
  component: z.string().trim().min(1).max(200),
  description: z.string().trim().min(5).max(2000),
  references: z.array(z.string().trim().regex(/^https:\/\/\S+$/)).max(10),
  preExistingIp: optText(2000),
  thirdPartyMaterials: optText(2000),
  taskId: uuid.nullable().optional(),
  workUpdateId: uuid.nullable().optional(),
});

/** A contractor saves their own unreviewed entry; an admin can save anyone's. RLS enforces both. */
export async function saveIpContribution(input: z.input<typeof ipInput>): Promise<ActionResult> {
  const user = await getCurrentAppUser();
  if (!user) return { ok: false, error: GENERIC };
  const p = ipInput.safeParse(input);
  if (!p.success) return { ok: false, error: "Check the date, text lengths and that every reference is an https link." };
  const d = p.data;
  if (user.role !== "admin" && d.employeeId !== user.id) return { ok: false, error: GENERIC };
  const db = await createServerSupabase();
  const row = {
    contributed_on: d.contributedOn, project: d.project, component: d.component, description: d.description,
    references: d.references, pre_existing_ip: d.preExistingIp, third_party_materials: d.thirdPartyMaterials,
    task_id: d.taskId ?? null, work_update_id: d.workUpdateId ?? null,
  };
  if (d.id) {
    const { data, error } = await db.from("ip_contributions").update(row).eq("id", d.id).select("id");
    if (!error && !data?.length) return { ok: false, error: "This entry has been reviewed and can't be changed." };
    return done({ error });
  }
  return done(await db.from("ip_contributions").insert({ ...row, employee_id: d.employeeId, created_by: user.id }));
}

export async function reviewIpContribution(id: string, note: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!uuid.safeParse(id).success || typeof note !== "string" || note.length > 2000) return { ok: false, error: GENERIC };
  const db = await createServerSupabase();
  return done(
    await db.from("ip_contributions").update({ reviewed_by: admin.id, reviewed_at: new Date().toISOString(), review_note: note.trim() || null }).eq("id", id),
  );
}

const accessInput = z.object({
  employeeId: uuid,
  system: z.enum(Object.keys(SYSTEM_LABELS) as [keyof typeof SYSTEM_LABELS]),
  systemLabel: optText(120),
  permissionLevel: optText(120),
  productionPatientData: z.boolean(),
  justification: optText(2000),
  notes: optText(2000),
});
export async function grantAccess(input: z.input<typeof accessInput>): Promise<ActionResult> {
  const admin = await requireAdmin();
  const p = accessInput.safeParse(input);
  if (!p.success) return { ok: false, error: GENERIC };
  const d = p.data;
  if (d.productionPatientData && (d.justification ?? "").length < 20) {
    return { ok: false, error: "Patient data access needs a justification of at least 20 characters." };
  }
  const db = await createServerSupabase();
  return done(
    await db.from("access_grants").insert({
      employee_id: d.employeeId, system: d.system, system_label: d.systemLabel, permission_level: d.permissionLevel,
      production_patient_data: d.productionPatientData, justification: d.justification, notes: d.notes, granted_by: admin.id,
    }),
  );
}

export async function revokeAccess(id: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!uuid.safeParse(id).success) return { ok: false, error: GENERIC };
  const db = await createServerSupabase();
  // Revoking on the day of the grant is allowed (revoked_on >= granted_on).
  return done(
    await db.from("access_grants").update({ revoked_by: admin.id, revoked_on: new Date().toISOString().slice(0, 10) }).eq("id", id).is("revoked_on", null),
  );
}
