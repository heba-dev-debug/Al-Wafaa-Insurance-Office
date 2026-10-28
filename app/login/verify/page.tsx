import type { Metadata } from "next";
import { AuthLayout } from "@/components/staff/auth/AuthLayout";
import { MfaView } from "@/components/staff/auth/MfaView";

export const metadata: Metadata = { title: "التحقق بخطوتين · مكتب الوفاء" };

export default function Page() {
  return (
    <AuthLayout>
      <MfaView />
    </AuthLayout>
  );
}
