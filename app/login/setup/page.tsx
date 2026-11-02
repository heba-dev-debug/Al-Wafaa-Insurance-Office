import type { Metadata } from "next";
import { AuthLayout } from "@/components/staff/auth/AuthLayout";
import { MfaSetupView } from "@/components/staff/auth/MfaSetupView";

export const metadata: Metadata = { title: "تفعيل التحقق بخطوتين · مكتب الوفاء" };

export default function Page() {
  return (
    <AuthLayout>
      <MfaSetupView />
    </AuthLayout>
  );
}
