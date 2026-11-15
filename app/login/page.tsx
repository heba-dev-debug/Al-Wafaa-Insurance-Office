import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthLayout } from "@/components/staff/auth/AuthLayout";
import { LoginView, type LoginNotice } from "@/components/staff/auth/LoginView";

export const metadata: Metadata = { title: "تسجيل الدخول · مكتب الوفاء" };

export default function Page({ searchParams }: PageProps<"/login">) {
  return (
    <AuthLayout>
      {/* The form shows at once; the "why you were signed out" note follows from the URL. */}
      <Suspense fallback={<LoginView />}>
        <WithNotice searchParams={searchParams} />
      </Suspense>
    </AuthLayout>
  );
}

async function WithNotice({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { reason } = await searchParams;
  const notice: LoginNotice = reason === "idle" || reason === "disabled" || reason === "activated" || reason === "password_reset" ? reason : null;
  return <LoginView notice={notice} />;
}
