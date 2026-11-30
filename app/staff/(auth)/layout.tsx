import { AuthLayout } from "@/components/auth/auth-layout";

export default function StaffAuthLayout({ children }: { children: React.ReactNode }) {
  return <AuthLayout>{children}</AuthLayout>;
}
