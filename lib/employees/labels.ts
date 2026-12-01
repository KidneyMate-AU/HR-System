import type { Database } from "@/lib/database.types";

type Enums = Database["public"]["Enums"];

export const EMPLOYMENT_TYPE_LABELS: Record<Enums["employment_type"], string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  casual: "Casual",
  contractor: "Contractor",
  intern: "Intern",
};

export const COMPENSATION_PERIOD_LABELS: Record<Enums["compensation_period"], string> = {
  hourly: "Hourly",
  monthly: "Monthly",
  annual: "Annual",
};

export const STATUS_LABELS: Record<Enums["account_status"], string> = {
  invited: "Invited",
  onboarding: "Onboarding",
  active: "Active",
  suspended: "Suspended",
  archived: "Archived",
};

export const DOCUMENT_TYPE_LABELS: Record<Enums["document_type"], string> = {
  resume: "Resume",
  offer_letter: "Offer letter",
  employment_agreement: "Employment agreement",
  contractor_agreement: "Contractor agreement",
  nda: "NDA",
  identification: "Identification",
  other: "Other",
  signed_agreement: "Signed agreement",
  invoice: "Service invoice",
  service_statement: "Service statement",
  payment_confirmation: "Payment confirmation",
  transfer_receipt: "Transfer receipt",
  compliance_evidence: "Compliance evidence",
  reimbursement_receipt: "Reimbursement receipt",
};
