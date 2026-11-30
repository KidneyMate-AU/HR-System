import type { SupabaseClient } from "@supabase/supabase-js";
import { generateUsername } from "@/lib/auth/username";

export type CreateAdminInput = { email: string; fullName: string; password: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate({ email, fullName, password }: CreateAdminInput): void {
  if (!EMAIL_RE.test(email)) throw new Error("Enter a valid email address.");
  const name = fullName.trim();
  if (name.length < 2 || name.length > 120) {
    throw new Error("Full name must be between 2 and 120 characters.");
  }
  if (password.length < 14) throw new Error("Password must be at least 14 characters.");
  const nameKey = name.toLowerCase().replace(/\s+/g, "");
  if (password.toLowerCase().includes(nameKey)) {
    throw new Error("Password must not contain your name.");
  }
}

export async function createAdminAccount(
  client: SupabaseClient,
  input: CreateAdminInput,
): Promise<{ userId: string; username: string }> {
  validate(input);
  const fullName = input.fullName.trim();

  const { data: rows, error: listError } = await client.from("app_users").select("username");
  if (listError) throw new Error(`Could not read existing usernames: ${listError.message}`);
  const taken = new Set((rows ?? []).map((r: { username: string }) => r.username.toLowerCase()));
  const username = generateUsername(fullName, taken);

  const { data: created, error: authError } = await client.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
  });
  if (authError || !created.user) {
    throw new Error(`Could not create the auth user: ${authError?.message ?? "unknown error"}`);
  }
  const userId = created.user.id;

  const { error: insertError } = await client.from("app_users").insert({
    id: userId,
    role: "admin",
    username,
    full_name: fullName,
    status: "active",
  });
  if (insertError) {
    await client.auth.admin.deleteUser(userId);
    throw new Error(`Could not create the admin profile: ${insertError.message}`);
  }
  return { userId, username };
}
