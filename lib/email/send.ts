import "server-only";
import { Resend } from "resend";

export type SendResult =
  | { sent: true; id: string }
  | { sent: false; reason: "not_configured" | "failed"; message?: string };

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY) && Boolean(process.env.RESEND_FROM);
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: Buffer }[];
}): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!apiKey || !from) return { sent: false, reason: "not_configured" };
  try {
    const { data, error } = await new Resend(apiKey).emails.send({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      attachments: input.attachments,
    });
    if (error || !data) return { sent: false, reason: "failed", message: error?.message };
    return { sent: true, id: data.id };
  } catch (e) {
    // Never log the address or body; surface only the error message.
    return { sent: false, reason: "failed", message: e instanceof Error ? e.message : "send failed" };
  }
}
