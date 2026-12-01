import { describe, expect, it } from "vitest";
import { parseOfferMarkdown } from "@/lib/offers/markdown";
import { mergeDraftBody, offerMergeValues, renderOfferBody, type OrgSettingsRow } from "@/lib/offers/merge-values";

const org = {
  org_name: "KidneyMate",
  legal_name: "KidneyMate Pty Ltd",
  abn: "12 345 678 901",
  company_address: "1 Test St, Sydney NSW 2000",
  company_email: null,
  company_phone: null,
  website: null,
  signatory_name: "Sam Signer",
  signatory_title: "Director",
  reporting_tz: "Australia/Sydney",
} as unknown as OrgSettingsRow;

const base = {
  fullName: "Jane Citizen",
  address_line1: "2 Home Rd",
  address_line2: null,
  city: "Melbourne",
  state_region: "VIC",
  postcode: "3000",
  job_title: "Nurse",
  employment_type: "full_time" as const,
  department: { id: "d", name: "Clinical", archivedAt: null },
  start_date: "2026-12-01",
  compensation_amount: 85000,
  compensation_currency: "AUD",
  compensation_period: "annual" as const,
  weekly_hours: 38,
  probation_months: 6,
};
const today = new Date("2026-11-30T05:00:00Z");

describe("offerMergeValues", () => {
  it("formats compensation, hours, probation and dates", () => {
    const v = offerMergeValues(base, org, today);
    expect(v.compensation).toBe("AUD 85,000.00 per year");
    expect(v.working_hours).toBe("38 hours per week");
    expect(v.probation_period).toBe("6 months");
    expect(v.commencement_date).toBe("1 December 2026");
    expect(v.offer_date).toBe("30 November 2026");
    expect(v.employment_type).toBe("Full-time");
    expect(v.employee_address).toBe("2 Home Rd\nMelbourne VIC 3000");
    expect(v.company_name).toBe("KidneyMate Pty Ltd");
    expect(v.employment_conditions).toBe("");
  });

  it("handles hourly pay and no probation", () => {
    const v = offerMergeValues(
      { ...base, compensation_amount: 45.5, compensation_period: "hourly", probation_months: null, weekly_hours: null },
      org,
      today,
    );
    expect(v.compensation).toBe("AUD 45.50 per hour");
    expect(v.probation_period).toBe("None");
    expect(v.working_hours).toBe("");
  });

  it("escapes markdown in merged values so a name can't inject formatting", () => {
    const v = offerMergeValues({ ...base, fullName: "**Evil**" }, org, today);
    const { text } = renderOfferBody("Dear {{employee_name}}", v);
    const [p] = parseOfferMarkdown(text);
    expect(p).toEqual({ kind: "paragraph", text: [{ text: "Dear **Evil**" }] });
  });

  it("escapes heading and list markers on later lines of a value", () => {
    const v = offerMergeValues({ ...base, address_line1: "x\n# Heading\n- item" }, org, today);
    const blocks = parseOfferMarkdown(renderOfferBody("{{employee_address}}", v).text);
    expect(blocks.map((b) => b.kind)).toEqual(["paragraph"]);
  });

  it("reports unknown fields", () => {
    expect(renderOfferBody("{{nope}} {{job_title}}", offerMergeValues(base, org, today)).unknownFields).toEqual(["nope"]);
  });

  it("leaves {{offer_date}} unmerged in a new draft but fills everything else", () => {
    const v = offerMergeValues(base, org, today);
    const text = mergeDraftBody("{{offer_date}}\n\nDear {{employee_name}}", v);
    expect(text).toBe("{{offer_date}}\n\nDear Jane Citizen");
    expect(renderOfferBody(text, v).text).toBe("30 November 2026\n\nDear Jane Citizen");
  });
});

describe("contractor merge fields", () => {
  const contractor = {
    ...base,
    legal_name: "Rahim Uddin",
    business_name: "Rahim Digital",
    tax_residency: "Bangladesh",
    service_title: "Backend developer",
    service_scope: "API work",
    agreement_reference: "KM-2026-001",
    end_date: "2027-06-30",
  };
  const entity = { ...org, org_name: "KidneyMate", acn: "123 456 789", registered_country: "AU" } as unknown as OrgSettingsRow;
  const fees = {
    method: "proportional_monthly", monthly_fee: 25000, hourly_rate: null, currency: "BDT", weekly_target_hours: 40,
    monthly_target_hours: 160, payment_terms_days: 14, additional_hours_policy: "requires_approval",
  };

  it("fills the contractor, fee and entity fields", () => {
    const v = offerMergeValues(contractor, entity, today, fees);
    expect(v).toMatchObject({
      contractor_name: "Rahim Uddin", business_name: "Rahim Digital", tax_residency: "Bangladesh",
      service_title: "Backend developer", service_scope: "API work", agreement_reference: "KM-2026-001",
      expiry_date: "30 June 2027", monthly_fee: "BDT 25,000.00", hourly_rate: "", fee_currency: "BDT",
      weekly_target_hours: "40", monthly_target_hours: "160", payment_terms_days: "14",
      trading_name: "KidneyMate", entity_legal_name: "KidneyMate Pty Ltd", registered_country: "AU",
      abn: "ABN 12 345 678 901", acn: "ACN 123 456 789",
    });
    expect(v.fee_method).toMatch(/in proportion to approved hours/);
    expect(v.additional_hours_policy).toMatch(/separate approval/);
  });

  it("renders nothing for a blank ABN or ACN, never an empty label", () => {
    const blank = { ...org, abn: "  ", acn: null } as unknown as OrgSettingsRow;
    const v = offerMergeValues(contractor, blank, today, fees);
    expect(v.abn).toBe("");
    expect(v.acn).toBe("");
    expect(renderOfferBody("[{{abn}}{{acn}}]", v).text).toBe("[]");
  });

  it("shows a visible placeholder for fee fields when no terms apply, and never invents a name", () => {
    const v = offerMergeValues(base, org, today, null);
    expect(v.monthly_fee).toBe("[monthly fee not set]");
    expect(v.contractor_name).toBe("Jane Citizen");
    expect(v.business_name).toBe("");
  });
});
