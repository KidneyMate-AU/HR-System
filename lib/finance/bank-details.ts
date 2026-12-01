import { z } from "zod";
import { open, seal } from "@/lib/crypto/secret-box";

const INFO = "bank-details";
const text = (label: string, max = 120) =>
  z.string(`Enter ${label}.`).trim().min(1, `Enter ${label}.`).max(max, `Must be ${max} characters or fewer.`);
const optionalText = z.string().trim().max(60, "Must be 60 characters or fewer.").default("");

export const bankDetailsSchema = z.object({
  holderName: text("the account holder's name"),
  bankName: text("the bank name"),
  branch: optionalText,
  // Spaces are formatting only; the stored value is plain alphanumerics.
  accountNumber: z
    .string("Enter the account number.")
    .transform((v) => v.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^[A-Za-z0-9]{4,34}$/, "Use 4–34 letters or digits.")),
  swiftBic: z.string().trim().max(11, "Must be 11 characters or fewer.").default(""),
  routing: optionalText,
});
export type BankDetails = z.output<typeof bankDetailsSchema>;

export function sealBankDetails(d: BankDetails): { ciphertext: string; last4: string } {
  return { ciphertext: seal(JSON.stringify(d), INFO), last4: d.accountNumber.slice(-4) };
}

export function openBankDetails(ciphertext: string): BankDetails {
  return bankDetailsSchema.parse(JSON.parse(open(ciphertext, INFO)));
}
