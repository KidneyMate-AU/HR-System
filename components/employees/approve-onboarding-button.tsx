"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { setAccountStatus } from "@/lib/employees/account-actions";

type Props = {
  employeeId: string;
  setStatusAction: typeof setAccountStatus;
  disabled?: boolean;
};

/** Approves a submitted onboarding (status onboarding to active). Used on the Account and Onboarding tabs. */
export function ApproveOnboardingButton({ employeeId, setStatusAction, disabled }: Props) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      disabled={pending || disabled}
      onClick={() =>
        startTransition(async () => {
          const result = await setStatusAction(employeeId, "active");
          if (result.ok) toast.success("Onboarding approved");
          else toast.error(result.error);
        })
      }
    >
      Approve onboarding
    </Button>
  );
}
