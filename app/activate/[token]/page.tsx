import { Suspense } from "react";
import type { Metadata } from "next";
import { Note } from "@/components/Note";
import { ActivateView } from "@/components/staff/auth/ActivateView";
import { AuthLayout } from "@/components/staff/auth/AuthLayout";
import { getInvite } from "@/lib/queries/staff";

export const metadata: Metadata = { title: "تفعيل الحساب · مكتب الوفاء", robots: { index: false } };

// The activation link (3.5, D-25), and the manager's new-password link: public, no sign-in.
// Each works once: 48 hours for activation, 24 for a new password.
export default function Page({ params }: PageProps<"/activate/[token]">) {
  return (
    <AuthLayout>
      <Suspense fallback={<div className="h-64" aria-busy="true" />}>
        <Activate params={params} />
      </Suspense>
    </AuthLayout>
  );
}

async function Activate({ params }: Pick<PageProps<"/activate/[token]">, "params">) {
  const { token } = await params;
  const invite = await getInvite(token);
  if (!invite) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-heading">تفعيل الحساب</h1>
        <Note tone="warn" title="الرابط ما بيشتغل">
          ممكن يكون انتهى (بيضل 48 ساعة)، أو انستعمل قبل، أو المدير بعت رابط أجدد. اطلب من المدير رابط جديد.
        </Note>
      </div>
    );
  }
  return <ActivateView token={token} name={invite.name} username={invite.username} mode={invite.kind} />;
}
