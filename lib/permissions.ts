import type { Permission, StaffRole } from "@/lib/queries/types";

// What each permission and role is called on the screens (3.5). What they allow is decided in
// the database (role_permissions, RLS, D-24); this is only their names.

export const ROLE_LABEL: Record<StaffRole, string> = { owner: "مدير عام", office: "موظف مكتب", followup: "موظف متابعة" };

export const PERMISSION_LABEL: Record<Permission, string> = {
  customers: "إضافة وتعديل العملاء",
  policies: "البوالص",
  licenses: "الرخص",
  finance: "الذمم وتسجيل الدفعات",
  finance_correct: "تصحيح دفعة",
  archive: "الأرشيف والدفاتر والمرفقات",
  followup: "المتابعة وتسجيل نتائج الاتصال",
  reports: "التقارير",
  reports_finance: "التقارير المالية",
  sensitive: "عرض رقم الهوية والرخص كامل",
  import: "استيراد Excel",
  export: "التصدير",
  settings: "الإعدادات",
  staff: "الموظفين والصلاحيات",
  audit: "سجل التعديلات",
};

export const PERMISSIONS = Object.keys(PERMISSION_LABEL) as Permission[];
export const ROLES = Object.keys(ROLE_LABEL) as StaffRole[];
