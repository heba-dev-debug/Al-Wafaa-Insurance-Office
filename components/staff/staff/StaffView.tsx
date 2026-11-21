import Link from "next/link";
import { Check, Plus } from "lucide-react";
import { ButtonLink, buttonClass } from "@/components/Button";
import { Card, CardHeader } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag } from "@/components/StatusTag";
import { PERMISSIONS, PERMISSION_LABEL, ROLES, ROLE_LABEL } from "@/lib/permissions";
import type { Permission, StaffMember, StaffRole } from "@/lib/queries/types";

// Staff and permissions (3.5, D-24, D-25): who works here, their role and state, and what each
// role gives. What a role gives is read from the database; this only shows it.

export function staffStatus(s: StaffMember) {
  if (!s.isActive) return <StatusTag tone="danger">موقوف</StatusTag>;
  if (!s.activated) {
    return s.inviteExpiresAt ? <StatusTag tone="warn">بيستنى التفعيل</StatusTag> : <StatusTag tone="neutral">الرابط انتهى</StatusTag>;
  }
  return <StatusTag tone="ok">فعّال</StatusTag>;
}

function StaffTable({ staff, myId }: { staff: StaffMember[]; myId: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-base">
        <caption className="sr-only">الموظفين</caption>
        <thead>
          <tr className="border-y border-line bg-table-head text-sm text-muted">
            <th className="px-[22px] py-3 text-start font-medium">الموظف</th>
            <th className="px-3 py-3 text-start font-medium">الدور</th>
            <th className="px-3 py-3 text-start font-medium">آخر دخول</th>
            <th className="px-3 py-3 text-start font-medium">الحالة</th>
            <th className="px-[22px] py-3 text-end font-medium">
              <span className="sr-only">إجراء</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {staff.map((s) => (
            <tr key={s.id} className="border-b border-line last:border-0">
              <td className="px-[22px] py-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-[34px] shrink-0 items-center justify-center rounded-full bg-gold-soft font-semibold text-gold-text" aria-hidden="true">
                    {s.name.trim().charAt(0)}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold text-heading">
                      {s.name}
                      {s.id === myId && <span className="ms-1.5 text-sm font-normal text-muted">(أنا)</span>}
                    </span>
                    <span className="block text-sm text-muted" dir="ltr">
                      {s.username}
                    </span>
                  </span>
                </div>
              </td>
              <td className="px-3 py-3">
                <StatusTag tone={s.role === "owner" ? "info" : "neutral"}>{ROLE_LABEL[s.role]}</StatusTag>
                {s.extraPermissions.length > 0 && (
                  <span className="ms-1.5 text-sm text-muted">+{s.extraPermissions.length}</span>
                )}
              </td>
              <td className="px-3 py-3">{s.lastLoginAt ? <DateText value={s.lastLoginAt} style="datetime" /> : <span className="text-muted">—</span>}</td>
              <td className="px-3 py-3">{staffStatus(s)}</td>
              <td className="px-[22px] py-3 text-end">
                <Link href={`/staff/${s.id}`} className={buttonClass("secondary", "sm")}>
                  تعديل
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PermissionsMatrix({ roles }: { roles: Record<StaffRole, Permission[]> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-base">
        <caption className="sr-only">صلاحيات الأدوار</caption>
        <thead>
          <tr className="border-y border-line bg-table-head text-sm text-muted">
            <th className="px-[22px] py-3 text-start font-medium">الصلاحية</th>
            {ROLES.map((r) => (
              <th key={r} className="px-3 py-3 text-center font-medium">
                {ROLE_LABEL[r]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PERMISSIONS.map((p) => (
            <tr key={p} className="border-b border-line last:border-0">
              <td className="px-[22px] py-2.5">{PERMISSION_LABEL[p]}</td>
              {ROLES.map((r) => (
                <td key={r} className="px-3 py-2.5 text-center">
                  {roles[r].includes(p) ? (
                    <Check className="mx-auto size-5 text-ok" aria-label="آه" />
                  ) : (
                    <span className="text-muted" aria-label="لا">
                      —
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StaffView({ staff, roles, myId }: { staff: StaffMember[]; roles: Record<StaffRole, Permission[]>; myId: string }) {
  return (
    <>
      <PageHeader
        title="الموظفين والصلاحيات"
        eyebrow="الإدارة"
        actions={
          <ButtonLink href="/staff/new" variant="primary" icon={<Plus className="size-4" aria-hidden="true" />}>
            موظف جديد
          </ButtonLink>
        }
      />
      <Card padded={false}>
        <CardHeader title="الموظفين" />
        <StaffTable staff={staff} myId={myId} />
      </Card>
      <Card padded={false}>
        <CardHeader title="صلاحيات الأدوار">
          <span className="text-sm text-muted">المدير بيقدر يعطي موظف صلاحية زيادة لحاله، أو يشيل وحدة.</span>
        </CardHeader>
        <PermissionsMatrix roles={roles} />
      </Card>
    </>
  );
}
