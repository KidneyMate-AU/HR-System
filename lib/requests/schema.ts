import { z } from "zod";
import { terms, type EngagementType } from "@/lib/terms";
import { zonedTimeToUtc } from "@/lib/time/work-date";
import type { SupportedTimeZone } from "@/lib/time/zones";

export const REQUEST_TYPES = ["attendance_correction", "availability_change", "password_reset", "document_request", "payment", "general"] as const;
export const REQUEST_STATUSES = ["open", "awaiting_response", "resolved", "rejected"] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const TYPE_LABELS: Record<RequestType, string> = {
  attendance_correction: "Attendance correction",
  availability_change: "Availability change",
  password_reset: "Password reset",
  document_request: "Document request",
  payment: "Payment request",
  general: "General",
};
/** The label shown to a person: the payment request is worded by engagement type. */
export const typeLabel = (type: RequestType, engagement: EngagementType = "employee") =>
  type === "payment" ? terms(engagement).paymentRequest : TYPE_LABELS[type];
export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  open: "Open",
  awaiting_response: "Awaiting response",
  resolved: "Resolved",
  rejected: "Rejected",
};

/** Attachments reuse the task rules (same MIME list, 10 MB) in their own bucket. */
export const REQUEST_BUCKET = "request-attachments";

const optional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" || v === null ? undefined : v), s.optional());
export const requestSchema = z
  .object({
    type: z.enum(REQUEST_TYPES),
    subject: z.string().trim().min(1, "Enter a subject.").max(160, "Must be 160 characters or fewer."),
    body: z.string().trim().min(1, "Enter the details.").max(10000, "Must be 10,000 characters or fewer."),
    workDate: optional(z.iso.date("Enter a valid date.")),
    requestedStart: optional(z.iso.datetime({ local: true, message: "Enter a valid time." })),
    requestedEnd: optional(z.iso.datetime({ local: true, message: "Enter a valid time." })),
    claimedMinutes: optional(z.coerce.number().int("Whole minutes only.").min(0).max(1440)),
  })
  .refine((r) => !r.requestedStart || !r.requestedEnd || r.requestedEnd > r.requestedStart, {
    path: ["requestedEnd"],
    message: "The end must be after the start.",
  });
export type RequestInput = z.input<typeof requestSchema>;

export const messageSchema = z.string().trim().min(1).max(10000);

/** A `datetime-local` value (yyyy-MM-ddTHH:mm) read as wall-clock time in `tz`, as a UTC ISO instant. */
export function localInputToUtc(v: string | undefined, tz: SupportedTimeZone): string | undefined {
  if (!v) return undefined;
  const [date = "", time = ""] = v.split("T");
  return zonedTimeToUtc(date, time, tz).toISOString();
}
