import {
  Banknote,
  Bell,
  BookOpen,
  CalendarClock,
  ChartColumn,
  FileText,
  HandCoins,
  House,
  IdCard,
  KeyRound,
  LayoutDashboard,
  List,
  Receipt,
  Settings,
  type LucideIcon,
  Upload,
  Users,
} from "lucide-react";
import type { Permission, StaffRole } from "@/lib/queries/types";

// Staff navigation, in the order of the approved design (D-10).
// Links are filtered by permission here, and the server refuses the rest anyway (D-24).

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  permission: Permission;
  badge?: "today";
};

export type NavGroup = { title?: string; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    items: [
      { href: "/today", label: "شغل اليوم", icon: House, permission: "followup", badge: "today" },
      { href: "/messages", label: "التنبيهات والرسائل", icon: Bell, permission: "followup" },
      { href: "/expiring", label: "قرّبت تنتهي", icon: CalendarClock, permission: "policies" },
      { href: "/overview", label: "لوحة الأرقام", icon: LayoutDashboard, permission: "reports" },
    ],
  },
  {
    title: "السجلات",
    items: [
      { href: "/customers", label: "العملاء", icon: Users, permission: "customers" },
      { href: "/policies", label: "البوالص", icon: FileText, permission: "policies" },
      { href: "/licenses", label: "الرخص", icon: IdCard, permission: "licenses" },
    ],
  },
  {
    title: "المالية",
    items: [
      { href: "/finance", label: "الذمم والدفعات", icon: Banknote, permission: "finance" },
      { href: "/archive", label: "الأرشيف والدفاتر", icon: BookOpen, permission: "archive" },
      { href: "/reports", label: "التقارير", icon: ChartColumn, permission: "reports" },
    ],
  },
  {
    title: "الإدارة",
    items: [
      { href: "/staff", label: "الموظفين والصلاحيات", icon: KeyRound, permission: "staff" },
      { href: "/audit", label: "سجل التعديلات", icon: List, permission: "audit" },
      { href: "/import", label: "استيراد وتصدير Excel", icon: Upload, permission: "import" },
      { href: "/settings", label: "الإعدادات", icon: Settings, permission: "settings" },
    ],
  },
];

// Bottom bar on phones. "المزيد" opens the full menu.
export const MOBILE_TABS: NavItem[] = [
  { href: "/today", label: "اليوم", icon: House, permission: "followup" },
  { href: "/customers", label: "العملاء", icon: Users, permission: "customers" },
  { href: "/finance/pay", label: "دفعة", icon: Receipt, permission: "finance" },
  { href: "/messages", label: "التنبيهات", icon: Bell, permission: "followup" },
];

// The "جديد" menu in the top bar.
export const NEW_ITEMS: NavItem[] = [
  { href: "/customers/new", label: "عميل", icon: Users, permission: "customers" },
  { href: "/policies/new", label: "بوليصة", icon: FileText, permission: "policies" },
  { href: "/licenses/new", label: "رخصة", icon: IdCard, permission: "licenses" },
  { href: "/finance/pay", label: "دفعة من عميل", icon: Receipt, permission: "finance" },
  { href: "/finance/debt", label: "دين على عميل", icon: HandCoins, permission: "finance" },
];

export const ROLE_LABEL: Record<StaffRole, string> = {
  owner: "المدير العام",
  office: "موظف مكتب",
  followup: "موظف متابعة",
};

export function allowed<T extends { permission: Permission }>(items: T[], permissions: Permission[]) {
  return items.filter((item) => permissions.includes(item.permission));
}

export function visibleGroups(permissions: Permission[]): NavGroup[] {
  return NAV_GROUPS.map((group) => ({ ...group, items: allowed(group.items, permissions) })).filter(
    (group) => group.items.length > 0,
  );
}

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
