import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const PDF = Buffer.from("%PDF-test-bytes");
vi.mock("@/lib/offers/pdf", () => ({ renderOfferPdf: vi.fn(async () => PDF) }));
vi.mock("@/lib/documents/service", () => ({
  prepareUpload: vi.fn(async () => ({ ok: true, path: "p", token: "t", pendingId: "pid" })),
  finalizeUpload: vi.fn(async () => ({ ok: true, documentId: "doc1", versionId: "docv1" })),
}));
vi.mock("@/lib/email/templates", () => ({ renderEmail: vi.fn(async () => ({ subject: "s", html: "h", text: "t" })) }));
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn(async () => ({ sent: true })) }));
vi.mock("@/lib/notifications/notify", () => ({ notifyUser: vi.fn(async () => undefined) }));
vi.mock("@/lib/settings/logo-service", () => ({ getLogoDataUrlWith: vi.fn(async () => null) }));

import { issueOfferWith } from "@/lib/offers/service";

type Result = { data?: unknown; error?: { code?: string; message?: string } | null };

/** A chainable stand-in for the Supabase client: every query resolves to the table's canned result. */
function fakeDb(tables: Record<string, { one?: unknown; list?: unknown[] }>, rpc: Record<string, Result> = {}) {
  const inserts: Record<string, unknown[]> = {};
  const calls: string[] = [];
  const db = {
    from(table: string) {
      const t = tables[table] ?? {};
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "lte", "in", "order", "limit", "update", "delete"]) b[m] = () => b;
      b.insert = (row: unknown) => ((inserts[table] ??= []).push(row), b);
      b.maybeSingle = async () => ({ data: t.one ?? null, error: null });
      b.single = async () => ({ data: t.one ?? { id: "new-id" }, error: null });
      b.then = (res: (v: Result) => unknown) => res({ data: t.list ?? [], error: null });
      return b;
    },
    rpc: async (name: string): Promise<Result> => {
      calls.push(name);
      return rpc[name] ?? { data: null, error: null };
    },
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "c@example.com" } }, error: null }) } },
    storage: { from: () => ({ uploadToSignedUrl: async () => ({ error: null }), remove: async () => ({ error: null }) }) },
  };
  return { db: db as never, inserts, calls };
}

const org = {
  org_name: "KidneyMate", legal_name: "KidneyMate Pty Ltd", abn: null, acn: null, company_address: "1 St", registered_country: "AU",
  signatory_name: "Sam", signatory_title: "Director", reporting_tz: "UTC", brand_accent: null, gst_status: "unknown", billing_email: null,
};
const employee = { id: "emp1", job_title: "Dev", app_users: { full_name: "Jane Citizen" }, departments: null };
const actor = { id: "adm", role: "admin", status: "active" } as const;

function setup(agreementType: string, blockers: string[]) {
  const user = fakeDb({
    offer_letters: { one: { id: "o1", employee_id: "emp1", status: "draft", agreement_type: agreementType, title: null }, list: [{ id: "o1" }] },
    offer_letter_drafts: { one: { body_md: "Hello {{contractor_name}}" } },
    offer_letter_versions: { one: { id: "ver1" }, list: [] },
  });
  const service = fakeDb(
    { app_users: { one: { status: "active" } }, employees: { one: employee }, org_settings: { one: org } },
    { entity_issue_blockers: { data: blockers, error: null } },
  );
  return { user, service, deps: { user: user.db, service: service.db, origin: "https://staff.test" } };
}

beforeEach(() => vi.clearAllMocks());

describe("issueOfferWith agreements", () => {
  it("refuses a contractor agreement while legal-entity fields are blank", async () => {
    const { deps, user } = setup("independent_contractor_agreement", ["Registered address", "Signatory name"]);
    const res = await issueOfferWith(deps, actor, "o1");
    expect(res).toEqual({
      ok: false,
      error: "Complete Legal entity & billing before issuing: Registered address, Signatory name",
    });
    expect(user.inserts.offer_letter_versions).toBeUndefined();
  });

  it("does not check the legal entity for an offer letter", async () => {
    const { deps, service } = setup("offer_letter", ["Legal name"]);
    const res = await issueOfferWith(deps, actor, "o1");
    expect(res.ok).toBe(true);
    expect(service.calls).not.toContain("entity_issue_blockers");
  });

  it("issues a contractor agreement once the entity is complete, storing the checksum of the PDF and the entity snapshot", async () => {
    const { deps, user } = setup("independent_contractor_agreement", []);
    const res = await issueOfferWith(deps, actor, "o1");
    expect(res.ok).toBe(true);
    const row = (user.inserts.offer_letter_versions as { checksum: string; entity_snapshot: Record<string, unknown> }[])[0]!;
    expect(row.checksum).toBe(createHash("sha256").update(PDF).digest("hex"));
    expect(row.entity_snapshot).toMatchObject({ legal_name: "KidneyMate Pty Ltd", registered_country: "AU" });
  });
});
