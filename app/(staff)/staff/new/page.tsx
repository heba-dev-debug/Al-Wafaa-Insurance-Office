import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { StaffForm } from "@/components/staff/staff/StaffForm";
import { requirePermission } from "@/lib/queries/session";
import { getRolePermissions } from "@/lib/queries/staff";

export const metadata: Metadata = { title: "إضافة موظف · مكتب الوفاء" };

export default function Page() {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <NewStaff />
    </Suspense>
  );
}

async function NewStaff() {
  const viewer = await requirePermission("staff");
  const roles = await getRolePermissions();
  return (
    <>
      <PageHeader
        title="إضافة موظف"
        eyebrow={
          <>
            <Link href="/staff" className="hover:underline">
              الموظفين والصلاحيات
            </Link>{" "}
            / جديد
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
        <StaffForm roles={roles} canMakeOwner={viewer.role === "owner"} />
        <aside className="h-fit rounded-[12px] border border-note-info-border bg-note-info-bg px-4 py-3.5 text-info">
          <div className="mb-2 flex items-center gap-2 font-semibold">
            <KeyRound className="size-[18px]" aria-hidden="true" />
            كيف بيصير الأمان
          </div>
          <ul className="list-disc space-y-1.5 ps-5 text-base">
            <li>الموظف بيختار كلمة السر بنفسه من الرابط، وما حدا بيشوفها، ولا حتى المدير.</li>
            <li>الرابط بيشتغل مرة وحدة، ولمدة 48 ساعة.</li>
            <li>إذا ترك الشغل، المدير بيوقف حسابه بكبسة، وكل شغله بيضل محفوظ باسمه.</li>
          </ul>
        </aside>
      </div>
    </>
  );
}
