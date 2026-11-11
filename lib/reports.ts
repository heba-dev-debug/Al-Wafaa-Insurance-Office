import type { Permission } from "@/lib/queries/types";

// The reports (B, 7.5, R-14): what each one is called, who may open it, which filters it takes and
// which columns it shows. Each one runs as report_<key>(p) in the database (D-37). The ones that
// already have a screen of their own (the cashbox, the audit log…) link there.

export type ReportColumnKind = "text" | "number" | "date" | "datetime" | "money" | "enum" | "bool";

export type ReportColumn = {
  key: string;
  header: string;
  kind?: ReportColumnKind;
  /** For "enum": the value's label. */
  labels?: Record<string, string>;
};

export type ReportFilter = "period" | "type" | "company" | "state";

export type ReportDef = {
  key: string;
  title: string;
  description: string;
  group: "money" | "documents" | "office";
  /** Every one of these is needed. */
  permissions: Permission[];
  filters: ReportFilter[];
  /** What the period filters on, for the hint under the dates. */
  periodOf?: string;
  states?: { value: string; label: string }[];
  columns: ReportColumn[];
  /** How to read the totals: amounts per currency, or counts per label. */
  totals?: "money" | { labels?: Record<string, string> };
};

export type ReportLink = { key: string; title: string; description: string; group: ReportDef["group"]; permissions: Permission[]; href: string };

export const GROUPS: { value: ReportDef["group"]; title: string }[] = [
  { value: "money", title: "مالية" },
  { value: "documents", title: "الوثائق والمتابعة" },
  { value: "office", title: "الإدارة" },
];

const METHOD = { cash: "نقدي", cheque: "شيك", transfer: "تحويل", card: "بطاقة" };
const DOC_STATE = {
  active: "سارية",
  expiring: "قرّبت",
  expired: "منتهية",
  awaiting_renewal: "بانتظار التجديد",
  draft: "مسودة",
  renewed: "مجددة",
  cancelled: "ملغاة",
};
const DOC_STATES = [
  { value: "all", label: "الكل" },
  { value: "active", label: "سارية" },
  { value: "expiring", label: "قرّبت" },
  { value: "expired", label: "منتهية" },
  { value: "renewed", label: "مجددة" },
  { value: "cancelled", label: "ملغاة" },
];
const OUTCOME = {
  will_renew: "رح يجدد",
  no_answer: "ما ردّ",
  remind_later: "ذكّرني بعدين",
  renewed_elsewhere: "جدّد بمكان ثاني",
  declined: "مش رح يجدد",
  wrong_number: "الرقم غلط",
};
const KIND = { whatsapp_call: "مكالمة واتساب", whatsapp_message: "رسالة واتساب", phone: "تلفون", visit: "زيارة" };
const STEP = { first: "قبل أسبوع", reminder: "قبل 3 أيام", last: "قبل يوم", today: "يوم الانتهاء", manual: "رسالة يدوية" };

export const REPORTS: ReportDef[] = [
  {
    key: "payments",
    title: "الدفعات اليومية والشهرية",
    description: "كل دفعة مع سندها وموظفها، بدون المصحّحة",
    group: "money",
    permissions: ["reports", "finance"],
    filters: ["period"],
    periodOf: "تاريخ الدفع",
    totals: "money",
    columns: [
      { key: "paid_at", header: "الوقت", kind: "datetime" },
      { key: "number", header: "رقم الدفعة" },
      { key: "customer", header: "العميل" },
      { key: "amount", header: "المبلغ", kind: "money" },
      { key: "method", header: "الطريقة", kind: "enum", labels: METHOD },
      { key: "received_by", header: "استلمها" },
      { key: "paper_ref", header: "المرجع الورقي" },
    ],
  },
  {
    key: "receivables",
    title: "الذمم المستحقة والمتأخرة",
    description: "اللي عليه متبقي، مرتّب حسب الاستحقاق",
    group: "money",
    permissions: ["reports", "finance"],
    filters: ["period", "state"],
    periodOf: "مستحقة لحد آخر الفترة",
    states: [
      { value: "all", label: "الكل" },
      { value: "overdue", label: "متأخرة" },
      { value: "partial", label: "مدفوعة جزئيًا" },
      { value: "unpaid", label: "غير مدفوعة" },
    ],
    totals: "money",
    columns: [
      { key: "number", header: "الذمة" },
      { key: "customer", header: "العميل" },
      { key: "description", header: "الوصف" },
      { key: "due_on", header: "الاستحقاق", kind: "date" },
      { key: "amount", header: "المبلغ", kind: "money" },
      { key: "paid", header: "المدفوع", kind: "money" },
      { key: "remaining", header: "المتبقي", kind: "money" },
      { key: "status", header: "الحالة", kind: "enum", labels: { overdue: "متأخرة", partial: "جزئية", unpaid: "غير مدفوعة", paid: "مدفوعة" } },
      { key: "overdue_days", header: "أيام التأخير", kind: "number" },
    ],
  },
  {
    key: "payments_by_staff",
    title: "الدفعات حسب الموظف",
    description: "كم استلم كل موظف بالفترة",
    group: "money",
    permissions: ["reports", "finance"],
    filters: ["period"],
    periodOf: "تاريخ الدفع",
    totals: "money",
    columns: [
      { key: "staff", header: "الموظف" },
      { key: "payments", header: "عدد الدفعات", kind: "number" },
      { key: "amount", header: "المجموع", kind: "money" },
    ],
  },
  {
    key: "by_company",
    title: "العمليات حسب شركة التأمين",
    description: "البوالص والأقساط لكل شركة",
    group: "money",
    permissions: ["reports", "policies"],
    filters: ["period", "type", "company"],
    periodOf: "بداية البوليصة",
    totals: "money",
    columns: [
      { key: "company", header: "الشركة" },
      { key: "policies", header: "البوالص", kind: "number" },
      { key: "renewals", header: "منها تجديد", kind: "number" },
      { key: "premiums", header: "الأقساط", kind: "money" },
    ],
  },
  {
    key: "policies",
    title: "البوالص السارية والمنتهية",
    description: "حسب الحالة والنوع والشركة",
    group: "documents",
    permissions: ["reports", "policies"],
    filters: ["period", "state", "type", "company"],
    periodOf: "تاريخ الانتهاء",
    states: DOC_STATES,
    totals: "money",
    columns: [
      { key: "number", header: "البوليصة" },
      { key: "customer", header: "العميل" },
      { key: "type", header: "النوع" },
      { key: "company", header: "الشركة" },
      { key: "expires_on", header: "الانتهاء", kind: "date" },
      { key: "premium", header: "القسط", kind: "money" },
      { key: "state", header: "الحالة", kind: "enum", labels: DOC_STATE },
      { key: "responsible", header: "المسؤول" },
    ],
  },
  {
    key: "renewals",
    title: "التجديدات",
    description: "البوالص والرخص اللي تجددت بالفترة",
    group: "documents",
    permissions: ["reports", "policies"],
    filters: ["period"],
    periodOf: "تاريخ التجديد",
    columns: [
      { key: "renewed_on", header: "تاريخ التجديد", kind: "date" },
      { key: "kind", header: "النوع" },
      { key: "ref", header: "الرقم أو اللوحة" },
      { key: "customer", header: "العميل" },
      { key: "old_expires", header: "انتهاء القديمة", kind: "date" },
      { key: "new_expires", header: "انتهاء الجديدة", kind: "date" },
      { key: "by_staff", header: "جدّدها" },
    ],
  },
  {
    key: "licenses",
    title: "رخص المركبات والشخصية",
    description: "الرخص اللي بتنتهي بالفترة وحالتها",
    group: "documents",
    permissions: ["reports", "licenses"],
    filters: ["period", "state"],
    periodOf: "تاريخ الانتهاء",
    states: DOC_STATES,
    columns: [
      { key: "kind", header: "الرخصة" },
      { key: "subject", header: "اللوحة أو الفئة" },
      { key: "customer", header: "العميل" },
      { key: "expires_on", header: "الانتهاء", kind: "date" },
      { key: "state", header: "الحالة", kind: "enum", labels: DOC_STATE },
      { key: "last4", header: "آخر 4" },
      { key: "responsible", header: "المسؤول" },
    ],
  },
  {
    key: "no_reply",
    title: "اللي ما ردّوا على التنبيهات",
    description: "رسائل انبعتت وما إجا عليها رد",
    group: "documents",
    permissions: ["reports", "followup"],
    filters: ["period"],
    periodOf: "تاريخ الإرسال",
    columns: [
      { key: "sent_at", header: "انبعتت", kind: "datetime" },
      { key: "customer", header: "العميل" },
      { key: "document", header: "الوثيقة" },
      { key: "detail", header: "التفاصيل" },
      { key: "expires_on", header: "الانتهاء", kind: "date" },
      { key: "step", header: "الموعد", kind: "enum", labels: STEP },
      { key: "assigned", header: "المسؤول" },
    ],
  },
  {
    key: "contacts",
    title: "المتابعات والاتصالات",
    description: "كل اتصال أو رسالة ونتيجتها",
    group: "documents",
    permissions: ["reports", "followup"],
    filters: ["period"],
    periodOf: "تاريخ التواصل",
    totals: { labels: OUTCOME },
    columns: [
      { key: "at", header: "الوقت", kind: "datetime" },
      { key: "customer", header: "العميل" },
      { key: "kind", header: "النوع", kind: "enum", labels: KIND },
      { key: "outcome", header: "النتيجة", kind: "enum", labels: OUTCOME },
      { key: "next_on", header: "الموعد الجاي", kind: "date" },
      { key: "note", header: "ملاحظة" },
      { key: "staff", header: "الموظف" },
    ],
  },
  {
    key: "customers",
    title: "العملاء",
    description: "العملاء الجدد ومين أحالهم",
    group: "office",
    permissions: ["reports", "customers"],
    filters: ["period"],
    periodOf: "تاريخ الإضافة",
    totals: {},
    columns: [
      { key: "added_on", header: "أُضيف", kind: "date" },
      { key: "number", header: "رقم العميل" },
      { key: "customer", header: "العميل" },
      { key: "area", header: "المنطقة" },
      { key: "source", header: "مين أحاله" },
      { key: "policies", header: "البوالص", kind: "number" },
      { key: "consent", header: "موافق على واتساب", kind: "bool" },
    ],
  },
];

/** Reports that already have a screen of their own. */
export const REPORT_LINKS: ReportLink[] = [
  { key: "cashbox", title: "صندوق اليوم وإغلاقه", description: "المستلم حسب الطريقة، والإغلاق", group: "money", permissions: ["finance"], href: "/finance/cashbox" },
  { key: "expiring", title: "اللي قرّب ينتهي", description: "البوالص والرخص مع بعض", group: "documents", permissions: ["policies"], href: "/expiring" },
  { key: "messages", title: "الرسائل والتنبيهات", description: "اللي جاهزة، اللي انبعتت، ورد العملاء", group: "documents", permissions: ["followup"], href: "/messages" },
  { key: "audit", title: "التعديلات المالية والإدارية", description: "سجل التعديلات بالفلاتر", group: "office", permissions: ["audit"], href: "/audit" },
  { key: "archive", title: "السجلات المربوطة بالدفاتر", description: "بالدفتر والصفحة والسند", group: "office", permissions: ["archive"], href: "/archive" },
  { key: "import", title: "الاستيراد والتصدير", description: "ملفات الإكسل وتقاريرها", group: "office", permissions: ["import"], href: "/import" },
  { key: "all_data", title: "تصدير كل البيانات", description: "نسخة من كل شي بملف Excel وحد، للمدير", group: "office", permissions: ["export"], href: "/export" },
];

export const reportByKey = (key: string) => REPORTS.find((r) => r.key === key) ?? null;
