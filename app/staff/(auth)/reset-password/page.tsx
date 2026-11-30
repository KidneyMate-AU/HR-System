import type { Metadata } from "next";
import { InvalidLinkNotice } from "@/components/auth/invalid-link-notice";
import { SetPasswordForm } from "@/components/auth/set-password-form";
import { resetPassword } from "@/lib/auth/activation-actions";
import { FINAL_LINK_ERRORS, isResetLinkUsable } from "@/lib/auth/activation-service";
import { INVALID_LINK_MESSAGE } from "@/lib/tokens/tokens";

// The token is in the URL: never send it on to another site as a Referer.
export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { token } = await searchParams;
  const value = typeof token === "string" ? token : "";
  const usable = await isResetLinkUsable(value);

  return (
    <>
      <h1 className="mb-5 text-lg">Choose a new password</h1>
      {usable ? (
        <SetPasswordForm
          action={resetPassword}
          token={value}
          finalErrors={FINAL_LINK_ERRORS}
          withUsername={false}
          submitLabel="Save password"
          pendingLabel="Saving…"
        />
      ) : (
        <InvalidLinkNotice message={INVALID_LINK_MESSAGE} />
      )}
    </>
  );
}
