import type { Database } from "@/lib/database.types";

type Enums = Database["public"]["Enums"];
export type ComplianceItem = Enums["compliance_item"];
export type ComplianceStatus = Enums["compliance_status"];
export type OrgTopic = Enums["org_assessment_topic"];
export type AccessSystem = Enums["access_system"];

export const ITEM_LABELS: Record<ComplianceItem, string> = {
  classification_assessment: "Classification assessment",
  identity: "Identity",
  tax_residency: "Tax residency",
  signed_agreement: "Signed agreement",
  ip_assignment: "IP assignment",
  confidentiality: "Confidentiality",
  information_security: "Information security",
  statement_of_work: "Statement of work",
  payment_details_verified: "Payment details verified",
  access_permissions: "Access permissions",
  offboarding: "Offboarding",
};
export const ITEMS = Object.keys(ITEM_LABELS) as ComplianceItem[];

export const STATUS_LABELS: Record<ComplianceStatus, string> = {
  pending: "Pending",
  completed: "Completed",
  requires_review: "Requires review",
  not_applicable: "Not applicable",
  expired: "Expired",
};

export const TOPIC_LABELS: Record<OrgTopic, string> = {
  contractor_classification: "Contractor classification",
  au_employment_obligations: "Australian employment obligations",
  bd_employment_obligations: "Bangladesh employment obligations",
  payg_withholding: "PAYG withholding",
  superannuation: "Superannuation",
  gst: "GST",
  tpar: "TPAR",
  overseas_taxation: "Overseas taxation",
  international_payments: "International payments",
  cross_border_privacy: "Cross-border privacy",
};

export const SYSTEM_LABELS: Record<AccessSystem, string> = {
  github: "GitHub",
  figma: "Figma",
  discord: "Discord",
  google_drive: "Google Drive",
  dev_infrastructure: "Dev infrastructure",
  staging_infrastructure: "Staging infrastructure",
  other: "Other",
};

export const TRACKING_ONLY = "Tracking only — KidneyMate does not determine legal compliance.";
export const PATIENT_DATA_WARNING =
  "Offshore access to identifiable production patient data is restricted by default. Record it only with a clear justification.";

export type ChecklistRow = {
  item: ComplianceItem;
  status: ComplianceStatus;
  notes: string;
  expiresOn: string;
  evidenceVersionId: string | null;
  confirmedBy: string | null;
  reviewedAt: string | null;
};
export type IpRow = {
  id: string;
  contributedOn: string;
  project: string;
  component: string;
  description: string;
  references: string[];
  preExistingIp: string;
  thirdPartyMaterials: string;
  taskId: string | null;
  workUpdateId: string | null;
  reviewedAt: string | null;
  reviewNote: string;
};
export type AccessRow = {
  id: string;
  system: AccessSystem;
  systemLabel: string;
  permissionLevel: string;
  productionPatientData: boolean;
  justification: string;
  grantedOn: string;
  revokedOn: string | null;
  notes: string;
};
export type AssessmentRow = { topic: OrgTopic; status: ComplianceStatus; notes: string; reviewedAt: string | null };
