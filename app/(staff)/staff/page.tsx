import { Suspense } from "react";
import type { Metadata } from "next";
import { StaffView } from "@/components/staff/staff/StaffView";
import { requirePermission } from "@/lib/queries/session";
import { getRolePermissions, getStaffMembers } from "@/lib/queries/staff";

export const metadata: Metadata = { title: "الموظفين والصلاحيات · مكتب الوفاء" };

export default function Page() {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Staff />
    </Suspense>
  );
}

async function Staff() {
  const viewer = await requirePermission("staff");
  const [staff, roles] = await Promise.all([getStaffMembers(), getRolePermissions()]);
  return <StaffView staff={staff} roles={roles} myId={viewer.staffId} />;
}
