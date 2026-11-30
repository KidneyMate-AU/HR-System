import type { Metadata } from "next";
import { InvalidLinkNotice } from "@/components/auth/invalid-link-notice";
import { SetPasswordForm } from "@/components/auth/set-password-form";
import { activateAccount } from "@/lib/auth/activation-actions";
import { FINAL_LINK_ERRORS, isActivationLinkUsable } from "@/lib/auth/activation-service";
import { INVALID_LINK_MESSAGE } from "@/lib/tokens/tokens";

// The token is in the URL: never send it on to another site as a Referer.
export const metadata: Metadata = { title: "Activate your account", referrer: "no-referrer" };

export default async function ActivatePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { token } = await searchParams;
  const value = typeof token === "string" ? token : "";
  const usable = await isActivationLinkUsable(value);

  return (
    <>
      <h1 className="mb-1 text-lg">Activate your account</h1>
      {usable ? (
        <>
          <p className="mb-5 text-sm text-muted-foreground">Confirm your username and choose a password.</p>
          <SetPasswordForm
            action={activateAccount}
            token={value}
          finalErrors={FINAL_LINK_ERRORS}
            withUsername
            submitLabel="Activate account"
            pendingLabel="Activating…"
          />
        </>
      ) : (
        <div className="mt-4">
          <InvalidLinkNotice message={INVALID_LINK_MESSAGE} />
        </div>
      )}
    </>
  );
}
