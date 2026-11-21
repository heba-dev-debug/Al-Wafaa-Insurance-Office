import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card } from "@/components/Card";
import { Note } from "@/components/Note";
import { PageHeader } from "@/components/PageHeader";
import { StaffActions } from "@/components/staff/staff/StaffActions";
import { StaffForm } from "@/components/staff/staff/StaffForm";
import { staffStatus } from "@/components/staff/staff/StaffView";
import { ROLE_LABEL } from "@/lib/permissions";
import { requirePermission } from "@/lib/queries/session";
import { getRolePermissions, getStaffMember } from "@/lib/queries/staff";

export const metadata: Metadata = { title: "تعديل موظف · مكتب الوفاء" };

export default function Page({ params }: PageProps<"/staff/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <EditStaff params={params} />
    </Suspense>
  );
}

async function EditStaff({ params }: Pick<PageProps<"/staff/[id]">, "params">) {
  const viewer = await requirePermission("staff");
  const { id } = await params;
  const [member, roles] = await Promise.all([getStaffMember(id), getRolePermissions()]);
  if (!member) notFound();
  const isMe = member.id === viewer.staffId;
  // The database refuses these anyway (staff RLS); the page just says so up front.
  const locked = (member.role === "owner" && viewer.role !== "owner") || (isMe && viewer.role !== "owner");

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {member.name} {staffStatus(member)}
          </span>
        }
        eyebrow={
          <>
            <Link href="/staff" className="hover:underline">
              الموظفين والصلاحيات
            </Link>{" "}
            / {ROLE_LABEL[member.role]}
          </>
        }
      />
      {locked ? (
        <Note tone="warn">{isMe ? "بس المدير العام بيعدّل حسابك." : "بس المدير العام بيعدّل حساب مدير."}</Note>
      ) : (
        <>
          <StaffForm member={member} roles={roles} canMakeOwner={viewer.role === "owner"} />
          <Card>
            <h2 className="mb-3 text-lg font-semibold text-heading">الحساب</h2>
            <StaffActions member={member} isMe={isMe} />
            {isMe && <p className="text-sm text-muted">ما بتقدري توقفي حسابك إنتِ.</p>}
          </Card>
        </>
      )}
    </>
  );
}
