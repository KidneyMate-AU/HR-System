export type EngagementType = "employee" | "contractor";

export type Terms = {
  person: string;
  people: string;
  engagement: string;
  compensation: string;
  offer: string;
  offerPlural: string;
  timesheet: string;
  payslip: string;
  paymentRequest: string;
  rate: string;
};

const TERMS: Record<EngagementType, Terms> = {
  employee: {
    person: "Employee",
    people: "Employees",
    engagement: "Employment",
    compensation: "Salary",
    offer: "Offer letter",
    offerPlural: "Offer letters",
    timesheet: "Timesheet",
    payslip: "Payslip",
    paymentRequest: "Salary request",
    rate: "Wage",
  },
  contractor: {
    person: "Contractor",
    people: "Contractors",
    engagement: "Service engagement",
    compensation: "Service fee",
    offer: "Service agreement",
    offerPlural: "Service agreements",
    timesheet: "Service-hours statement",
    payslip: "Payment confirmation",
    paymentRequest: "Payment request",
    rate: "Service rate",
  },
};

/** The wording for a kind of person: contractors are never called employees. */
export const terms = (t: EngagementType): Terms => TERMS[t];

export const ENGAGEMENT_TYPES = ["employee", "contractor"] as const satisfies readonly EngagementType[];
