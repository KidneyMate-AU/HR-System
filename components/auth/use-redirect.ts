"use client";

import { useActionState } from "react";
import type { ActionResult } from "@/lib/auth/actions";

/** Full page load so fresh auth cookies apply; server-side redirect() loops on Netlify. */
export function navigateTo(dest: string) {
  window.location.assign(dest);
}

type FormAction = (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;

/**
 * useActionState that navigates as soon as the action returns a destination. Done in the
 * action wrapper, not an effect: the page can re-render (and unmount the form) first.
 */
export function useRedirectingAction(action: FormAction) {
  return useActionState<ActionResult | null, FormData>(async (prev, form) => {
    const res = await action(prev, form);
    if (res.ok && res.redirectTo) navigateTo(res.redirectTo);
    return res;
  }, null);
}
