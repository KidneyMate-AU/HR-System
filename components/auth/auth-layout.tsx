import { getBranding } from "@/lib/branding";

/** Centred sign-in surface: the org name as text (no logo), then the page's card. */
export async function AuthLayout({ children }: { children: React.ReactNode }) {
  const { orgName } = await getBranding();
  return (
    <div className="flex flex-1 flex-col items-center justify-center bg-muted/40 px-4 py-12">
      <div className="w-full max-w-sm">
        <p className="mb-6 text-center text-base font-semibold tracking-tight">{orgName}</p>
        <div className="rounded-lg border bg-card p-6 text-card-foreground shadow-xs">{children}</div>
      </div>
    </div>
  );
}

const NOTICES: Record<string, string> = {
  timeout: "You were signed out after 12 hours of inactivity.",
  forbidden: "This account can't sign in here.",
};

export function noticeForReason(reason: string | string[] | undefined): string | undefined {
  return typeof reason === "string" ? NOTICES[reason] : undefined;
}
