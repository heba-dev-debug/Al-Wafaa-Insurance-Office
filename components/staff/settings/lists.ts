import type { SettingsList } from "@/lib/queries/types";

// The four lists in settings (4.10): their names and, where they have one, their groups.
// A plain module so both the server page and the client editor can read it.

type Group = { value: string; label: string };

export const LIST_INFO: Record<SettingsList, { title: string; one: string; hint: string; groupLabel?: string; groups?: Group[] }> = {
  types: {
    title: "أنواع التأمين",
    one: "نوع تأمين",
    hint: "كل نوع بيقول شو بيأمّن: مركبة، عقار، أو بدون (صحي، سفر…). نموذج البوليصة بيتغيّر حسبه.",
    groupLabel: "بيأمّن على",
    groups: [
      { value: "vehicle", label: "مركبة" },
      { value: "property", label: "عقار" },
      { value: "none", label: "بدون" },
    ],
  },
  companies: { title: "شركات التأمين", one: "شركة", hint: "الشركات اللي المكتب بيشتغل معها." },
  licenses: {
    title: "أنواع الرخص",
    one: "نوع رخصة",
    hint: "رخص المركبات (ترخيص سنوي، فحص…) والرخص الشخصية (سواقة، مهنة…).",
    groupLabel: "الرخصة لـ",
    groups: [
      { value: "vehicle", label: "مركبة" },
      { value: "personal", label: "شخص" },
    ],
  },
  sources: {
    title: "مصادر العملاء",
    one: "مصدر",
    hint: "خيارات «مين أحاله؟» بنموذج العميل.",
    groupLabel: "النوع",
    groups: [
      { value: "person", label: "شخص" },
      { value: "ad", label: "إعلان" },
      { value: "customer", label: "عميل" },
      { value: "other", label: "غيره" },
    ],
  },
};
