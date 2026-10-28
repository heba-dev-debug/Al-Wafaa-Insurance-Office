import type { Metadata } from "next";
import { AuthLayout } from "@/components/staff/auth/AuthLayout";
import { LoginView } from "@/components/staff/auth/LoginView";

export const metadata: Metadata = { title: "تسجيل الدخول · مكتب الوفاء" };

export default function Page() {
  return (
    <AuthLayout>
      <LoginView />
    </AuthLayout>
  );
}
