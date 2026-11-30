import { AuthLayout } from "@/components/auth/auth-layout";

export default function AdminAuthLayout({ children }: { children: React.ReactNode }) {
  return <AuthLayout>{children}</AuthLayout>;
}
