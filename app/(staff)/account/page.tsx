import { Suspense } from "react";
import type { Metadata } from "next";
import { Card } from "@/components/Card";
import { PageHeader } from "@/components/PageHeader";
import { ChangePasswordForm } from "@/components/staff/auth/ChangePasswordForm";
import { requireStaff } from "@/lib/queries/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "حسابي · مكتب الوفاء" };

// «حسابي» (D-25): every staff member, whatever their permissions, changes their own password here.
export default function Page() {
  return (
    <>
      <PageHeader title="حسابي" eyebrow="تغيير كلمة السر" />
      <Suspense fallback={<div className="h-64 rounded-card border border-line bg-card" aria-busy="true" />}>
        <Account />
      </Suspense>
    </>
  );
}

async function Account() {
  const viewer = await requireStaff();
  const supabase = await createClient();
  const { data: me } = await supabase.from("staff").select("username").eq("id", viewer.staffId).single();
  return (
    <Card>
      <p className="mb-5 text-muted">
        اسم المستخدم:{" "}
        <span dir="ltr" className="font-semibold text-heading">
          {me?.username ?? ""}
        </span>
      </p>
      <ChangePasswordForm username={me?.username ?? ""} />
    </Card>
  );
}
