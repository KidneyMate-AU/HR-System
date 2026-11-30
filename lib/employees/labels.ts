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
};

/**
 * `?notice=` on an employee profile after the account was created but the activation
 * email failed: the profile shows the error next to "Resend activation link".
 */
export const EMAIL_FAILED_NOTICE = "activation-email-failed";
export const EMAIL_FAILED_MESSAGE =
  "The employee was created, but the activation email couldn't be sent. Use “Resend activation link” to try again.";
