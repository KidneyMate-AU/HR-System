import type { Database } from "@/lib/database.types";

export type AgreementType = Database["public"]["Enums"]["agreement_type"];

/** Agreement types in the order they are offered; offer letters are employee-only wording. */
export const AGREEMENT_TYPE_LABELS: Record<AgreementType, string> = {
  offer_letter: "Offer letter",
  independent_contractor_agreement: "Independent contractor agreement",
  statement_of_work: "Statement of work",
  ip_assignment: "IP assignment",
  nda: "NDA",
  information_security_agreement: "Information security agreement",
  contractor_information_declaration: "Contractor information declaration",
  agreement_variation: "Agreement variation",
  termination_notice: "Termination notice",
  comprehensive_service_agreement: "Comprehensive service agreement",
};
