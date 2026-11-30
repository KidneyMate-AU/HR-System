import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/database.types";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { fromDraft, toDraft } from "@/lib/onboarding/schema";
import { requestCorrectionsWith } from "@/lib/onboarding/service";
import { seededAdminClient } from "../support/admin-client";
import { deleteEmployees } from "../support/cleanup";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const tag = randomUUID().slice(0, 8);
let admin: Awaited<ReturnType<typeof seededAdminClient>>;
let employeeId: string;
let employee: SupabaseClient<Database>;

const VALUES = {
  preferredName: "Sam",
  phone: "+61 400 111 222",
  dateOfBirth: "1990-05-05",
  addressLine1: "1 Test St",
  addressLine2: "",
  city: "Perth",
  stateRegion: "WA",
  postcode: "6000",
  country: "AU",
  linkedinUrl: "",
  portfolioUrl: "",
};

beforeAll(async () => {
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM;
  admin = await seededAdminClient();
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const res = await createEmployeeRecord(
    db,
    {
      fullName: "Correction Tester",
      email: `zzcorr.${tag}@kidneymate.test`,
      employeeCode: `ZC-${tag}`.toUpperCase(),
      jobTitle: "Test",
      departmentId: dept!.id,
      startDate: "2026-12-01",
    },
    admin.id,
  );
  if (!res.ok) throw new Error(res.error);
  employeeId = res.employeeId;
  const password = `Onboard-${randomUUID()}`;
  const { data, error } = await db.auth.admin.updateUserById(employeeId, { ban_duration: "none", password });
  if (error) throw error;
  await db.from("app_users").update({ status: "onboarding" }).eq("id", employeeId);
  employee = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signIn } = await employee.auth.signInWithPassword({ email: data.user.email!, password });
  if (signIn) throw signIn;

  // A resume is required to submit.
  const docId = randomUUID();
  const versionId = randomUUID();
  await db.from("employee_documents").insert({ id: docId, employee_id: employeeId, type: "resume", title: "Resume", created_by: admin.id });
  await db.from("employee_document_versions").insert({
    id: versionId,
    document_id: docId,
    version_no: 1,
    storage_path: `zz/${tag}/resume.pdf`,
    mime_type: "application/pdf",
    size_bytes: 100,
    uploaded_by: admin.id,
  });
  await db.from("employee_documents").update({ current_version_id: versionId }).eq("id", docId);
});

afterAll(async () => {
  await deleteEmployees(db, [employeeId]);
});

describe("requestCorrectionsWith", () => {
  it("rebuilds the draft from the profile so a resubmit keeps the admin's edits", async () => {
    expect((await employee.rpc("save_onboarding_draft", { p: toDraft(VALUES) })).error).toBeNull();
    expect((await employee.rpc("submit_onboarding")).error).toBeNull();

    // The admin corrects the phone number after the submission.
    const edited = await admin.client.from("employees").update({ phone: "+61 400 999 888" }).eq("id", employeeId).select("id");
    expect(edited.data).toHaveLength(1);

    expect(await requestCorrectionsWith(admin.client, employeeId, "Please check your address.")).toEqual({ ok: true });
    const { data: row } = await db
      .from("employees")
      .select("onboarding_draft, onboarding_submitted_at, onboarding_correction_note")
      .eq("id", employeeId)
      .single();
    expect(row?.onboarding_submitted_at).toBeNull();
    expect(row?.onboarding_correction_note).toBe("Please check your address.");
    expect(fromDraft(row?.onboarding_draft).phone).toBe("+61 400 999 888");
    expect(fromDraft(row?.onboarding_draft)).toEqual({ ...VALUES, phone: "+61 400 999 888" });

    // The employee resubmits without touching anything.
    const draft = fromDraft(row?.onboarding_draft);
    expect((await employee.rpc("save_onboarding_draft", { p: toDraft(draft) })).error).toBeNull();
    expect((await employee.rpc("submit_onboarding")).error).toBeNull();
    const { data: after } = await db.from("employees").select("phone, city").eq("id", employeeId).single();
    expect(after).toEqual({ phone: "+61 400 999 888", city: "Perth" });
  });

  it("refuses when nothing has been submitted", async () => {
    // Back to a submitted state, then send it back twice.
    expect(await requestCorrectionsWith(admin.client, employeeId, "Again, please.")).toEqual({ ok: true });
    expect(await requestCorrectionsWith(admin.client, employeeId, "And again.")).toEqual({
      ok: false,
      error: "This employee hasn't submitted their onboarding yet.",
    });
  });
});
