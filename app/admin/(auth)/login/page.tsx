import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { noticeForReason } from "@/components/auth/auth-layout";
import { signInAdmin } from "@/lib/auth/actions";
import { getCurrentAppUser } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Admin sign in" };

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Already signed in as an active admin: "/" applies the guard (and sends aal1 to /mfa).
  const user = await getCurrentAppUser();
  if (user && user.role === "admin" && user.status === "active") redirect("/");

  const { reason } = await searchParams;

  return (
    <>
      <h1 className="mb-5 text-lg">Admin sign in</h1>
      <LoginForm variant="admin" action={signInAdmin} notice={noticeForReason(reason)} />
    </>
  );
}
