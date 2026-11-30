import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Secret, TOTP } from "otpauth";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

function client() {
  return createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function signIn(email: string, password: string) {
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return c;
}

async function adminClient() {
  const c = await signIn("admin@kidneymate.test", "DevAdminPassword!1");
  const { data: factors, error } = await c.auth.mfa.listFactors();
  if (error) throw error;
  const factorId = factors.totp[0]?.id;
  if (!factorId) throw new Error("seed admin has no verified TOTP factor");
  const code = new TOTP({
    secret: Secret.fromBase32(TOTP_SECRET),
    algorithm: "SHA1",
    digits: 6,
    period: 30,
  }).generate();
  const { error: mfaError } = await c.auth.mfa.challengeAndVerify({ factorId, code });
  if (mfaError) throw mfaError;
  return c;
}

let admin: SupabaseClient;
let john: SupabaseClient;
let originalAccent: string;
let johnId: string;
let johnTz: string;
const createdDepartments: string[] = [];

beforeAll(async () => {
  admin = await adminClient();
  john = await signIn("john.smith@kidneymate.test", "DevEmployeePassword!1");
  const { data } = await admin.from("org_settings").select("brand_accent").single();
  originalAccent = data!.brand_accent;
  johnId = (await john.auth.getUser()).data.user!.id;
  johnTz = (await admin.from("app_users").select("display_tz").eq("id", johnId).single()).data!
    .display_tz;
});

afterAll(async () => {
  await admin.from("org_settings").update({ brand_accent: originalAccent }).eq("id", true);
  await john.rpc("set_display_tz", { p_tz: johnTz });
  for (const id of createdDepartments) {
    await admin.from("departments").update({ archived_at: new Date().toISOString() }).eq("id", id);
  }
});

describe("org_settings", () => {
  it("lets an aal2 admin update brand_accent", async () => {
    const { data, error } = await admin
      .from("org_settings")
      .update({ brand_accent: "#112233" })
      .eq("id", true)
      .select("brand_accent");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    const { data: read } = await admin.from("org_settings").select("brand_accent").single();
    expect(read?.brand_accent).toBe("#112233");
  });

  it("changes nothing for an employee", async () => {
    const { data } = await john
      .from("org_settings")
      .update({ brand_accent: "#445566" })
      .eq("id", true)
      .select("brand_accent");
    expect(data ?? []).toHaveLength(0);
    const { data: read } = await admin.from("org_settings").select("brand_accent").single();
    expect(read?.brand_accent).not.toBe("#445566");
  });
});

describe("departments", () => {
  it("lets an admin create, rename and archive; rejects case-insensitive duplicates", async () => {
    const name = `ZZTest-${randomUUID().slice(0, 8)}`;
    const { data, error } = await admin.from("departments").insert({ name }).select("id").single();
    expect(error).toBeNull();
    createdDepartments.push(data!.id);

    const dup = await admin.from("departments").insert({ name: name.toLowerCase() });
    expect(dup.error?.code).toBe("23505");

    const renamed = await admin
      .from("departments")
      .update({ name: `${name}-b` })
      .eq("id", data!.id)
      .select("name");
    expect(renamed.data?.[0]?.name).toBe(`${name}-b`);

    const archived = await admin
      .from("departments")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", data!.id)
      .select("archived_at");
    expect(archived.data?.[0]?.archived_at).not.toBeNull();
  });

  it("blocks employees from inserting", async () => {
    const { error } = await john
      .from("departments")
      .insert({ name: `ZZTest-${randomUUID().slice(0, 8)}` });
    expect(error).not.toBeNull();
  });
});

describe("set_display_tz", () => {
  it("updates the caller's own row", async () => {
    const { error } = await john.rpc("set_display_tz", { p_tz: "Australia/Melbourne" });
    expect(error).toBeNull();
    const { data } = await admin.from("app_users").select("display_tz").eq("id", johnId).single();
    expect(data?.display_tz).toBe("Australia/Melbourne");
  });
  it("rejects an unsupported zone", async () => {
    const { error } = await john.rpc("set_display_tz", { p_tz: "UTC" });
    expect(error).not.toBeNull();
  });
  it("refuses a suspended user", async () => {
    // Supabase Auth still signs Jane in; only the app and the database refuse her.
    const jane = await signIn("jane.doe@kidneymate.test", "DevEmployeePassword!1");
    const janeId = (await jane.auth.getUser()).data.user!.id;
    const { error } = await jane.rpc("set_display_tz", { p_tz: "Australia/Melbourne" });
    expect(error?.code).toBe("42501");
    const { data } = await admin.from("app_users").select("display_tz").eq("id", janeId).single();
    expect(data?.display_tz).toBe("Asia/Dhaka");
    await jane.auth.signOut({ scope: "local" });
  });
});
