"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/auth/actions";
import { requireEmployee } from "@/lib/auth/guards";
import { CHECK_FIELDS } from "@/lib/employees/details-service";
import { PERSONAL_DETAIL_COLUMNS, personalDetailsPatch } from "@/lib/employees/schema";
import { createServerSupabase } from "@/lib/supabase/server";
import { fieldErrorsOf } from "@/lib/validation";

/** An employee editing their own personal details, through the `update_my_profile` RPC. */
export async function updateMyPersonalDetails(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  await requireEmployee();
  const submitted = Object.fromEntries(
    Object.keys(PERSONAL_DETAIL_COLUMNS).map((k) => {
      const v = form.get(k);
      return [k, typeof v === "string" ? v : undefined];
    }),
  );
  const parsed = personalDetailsPatch(submitted);
  if (!parsed.success) return { ok: false, error: CHECK_FIELDS, fieldErrors: fieldErrorsOf(parsed.error) };
  if (Object.keys(parsed.patch).length === 0) return { ok: false, error: "Something went wrong. Please try again." };

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("update_my_profile", { p: parsed.patch });
  if (error) return { ok: false, error: "Couldn't save your details. Please try again." };
  revalidatePath("/", "layout");
  return { ok: true };
}
