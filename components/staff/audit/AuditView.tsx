import Link from "next/link";
import Form from "next/form";
import { Search } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card, CardHeader } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { inputClass } from "@/components/Field";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { formatCount } from "@/lib/format";
import type { AuditCategory, AuditEntry, Page } from "@/lib/queries/types";
import type { Query } from "@/lib/url";

// The audit log (3.6, D-17): who did what, to which record, before and after (the changed fields
// only, the old value struck through), and why. Nobody can change or delete it.

const PATH = "/audit";

const CATEGORIES: { value: AuditCategory; label: string }[] = [
  { value: "all", label: "الكل" },
  { value: "finance", label: "مالية" },
  { value: "customers", label: "عملاء" },
  { value: "policies", label: "بوالص ورخص" },
  { value: "archive", label: "أرشيف وملفات" },
  { value: "security", label: "دخول وأمان" },
];

const TABLE: Record<string, string> = {
  customers: "عميل",
  customer_phones: "هاتف عميل",
  customer_identities: "هوية عميل",
  vehicles: "مركبة",
  properties: "عقار",
  referral_sources: "مصدر عملاء",
  receivables: "ذمة",
  payments: "دفعة",
  payment_allocations: "توزيع دفعة",
  payment_reversals: "تصحيح دفعة",
  cash_closings: "إغلاق صندوق",
  policies: "بوليصة",
  insurance_companies: "شركة تأمين",
  insurance_types: "نوع تأمين",
  vehicle_licenses: "رخصة مركبة",
  personal_licenses: "رخصة شخصية",
  license_types: "نوع رخصة",
  ledgers: "دفتر",
  paper_refs: "مرجع ورقي",
  documents: "ملف",
  staff: "موظف",
  staff_invites: "رابط تفعيل",
  office_settings: "الإعدادات",
};

// The fields people ask about; anything else shows by its own name.
const FIELD: Record<string, string> = {
  full_name: "الاسم",
  name: "الاسم",
  area: "المنطقة",
  address: "العنوان",
  phone: "الهاتف",
  email: "الإيميل",
  notes: "ملاحظات",
  note: "ملاحظة",
  amount: "المبلغ",
  currency: "العملة",
  method: "الطريقة",
  description: "البيان",
  due_on: "الاستحقاق",
  paid_at: "تاريخ الدفع",
  reason: "السبب",
  role: "الدور",
  is_active: "فعّال",
  extra_permissions: "صلاحيات زيادة",
  revoked_permissions: "صلاحيات انشالت",
  username: "اسم المستخدم",
  whatsapp_consent: "موافقة واتساب",
  plate: "اللوحة",
  number: "الرقم",
  page: "الصفحة",
  line: "السطر",
  receipt_no: "السند",
  file_name: "اسم الملف",
  counted: "اللي بالإيد",
  expected: "حسب النظام",
  difference: "الفرق",
  date: "اليوم",
};

export function actionTag(e: AuditEntry): { tone: StatusTone; label: string } {
  const what = TABLE[e.table] ?? e.table;
  if (e.action === "login") {
    const failed = e.reason && e.reason !== "ok" && e.reason !== "mfa_ok";
    return failed ? { tone: "warn", label: "محاولة دخول فاشلة" } : { tone: "neutral", label: "دخول" };
  }
  if (e.action === "reveal") return { tone: "neutral", label: "عرض رقم مخفي" };
  if (e.action === "export") return { tone: "info", label: "تصدير" };
  if (e.action === "import") return { tone: "info", label: "استيراد" };
  if (e.action === "archive") return { tone: "danger", label: `أرشفة ${what}` };
  if (e.table === "payment_reversals") return { tone: "danger", label: "تصحيح دفعة" };
  if (e.action === "insert") return { tone: "ok", label: `${what} جديد` };
  return { tone: "info", label: `تعديل ${what}` };
}

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (value === "[hidden]") return "مخفي";
  if (value === true) return "آه";
  if (value === false) return "لا";
  if (Array.isArray(value)) return value.length ? value.map(show).join("، ") : "—";
  if (typeof value === "object") return JSON.stringify(value);
  const text = String(value);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

function Changes({ entry }: { entry: AuditEntry }) {
  const keys = Object.keys(entry.after ?? entry.before ?? {}).slice(0, 6);
  if (keys.length === 0) return <span className="text-muted">—</span>;
  return (
    <dl className="grid max-w-[420px] grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {keys.map((k) => (
        <div key={k} className="contents">
          <dt className="text-muted">{FIELD[k] ?? k}</dt>
          <dd className="m-0 min-w-0 break-words">
            {entry.before && k in entry.before && (
              <>
                <del className="text-danger">{show(entry.before[k])}</del>
                {" ← "}
              </>
            )}
            <span dir="auto">{show(entry.after?.[k])}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function recordHref(e: AuditEntry): string | null {
  if (!e.recordId) return null;
  switch (e.table) {
    case "customers":
      return `/customers/${e.recordId}`;
    case "payments":
      return `/finance/payments/${e.recordId}`;
    case "staff":
      return `/staff/${e.recordId}`;
    case "policies":
      return `/policies/${e.recordId}`;
    default:
      return null;
  }
}

const COLUMNS: Column<AuditEntry>[] = [
  { key: "at", header: "الوقت", cell: (e) => <span className="whitespace-nowrap"><DateText value={e.at} style="datetime" /></span> },
  { key: "staff", header: "الموظف", cell: (e) => e.staff?.name || <span className="text-muted">النظام أو غير معروف</span> },
  {
    key: "action",
    header: "العملية",
    cell: (e) => {
      const t = actionTag(e);
      return <StatusTag tone={t.tone}>{t.label}</StatusTag>;
    },
  },
  {
    key: "record",
    header: "السجل",
    cell: (e) => {
      const label = e.recordRef ?? TABLE[e.table] ?? e.table;
      const href = recordHref(e);
      return href ? (
        <Link href={href} className="num font-medium text-info hover:underline">
          {label}
        </Link>
      ) : (
        <span className="num">{label}</span>
      );
    },
  },
  { key: "changes", header: "قبل ← بعد", cell: (e) => <Changes entry={e} /> },
  { key: "reason", header: "السبب", cell: (e) => (e.reason && e.action !== "login" ? e.reason : <span className="text-muted">—</span>) },
];

export function AuditView({
  data,
  query,
  category,
  q,
  from,
  to,
}: {
  data: Page<AuditEntry>;
  query: Query;
  category: AuditCategory;
  q: string;
  from: string;
  to: string;
}) {
  return (
    <>
      <PageHeader title="سجل التعديلات" eyebrow="ما حدا بيقدر يعدّله أو يمسحه" />
      <Card padded={false}>
        <CardHeader
          title={
            <>
              العمليات <span className="num text-base font-normal text-muted">({formatCount(data.total)})</span>
            </>
          }
        >
          <FilterChips options={CATEGORIES} value={category} pathname={PATH} query={query} param="category" />
        </CardHeader>
        <Form action={PATH} role="search" className="flex flex-wrap items-end gap-2 px-[22px] pb-4">
          {category !== "all" && <input type="hidden" name="category" value={category} />}
          <label className="relative min-w-0 flex-[1_1_260px]">
            <span className="sr-only">بحث بالسجل</span>
            <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-5 text-muted" aria-hidden="true" />
            <input type="search" autoComplete="off" name="q" defaultValue={q} placeholder="اسم موظف، أو رقم سجل زي P-00012" className={`${inputClass} ps-11`} />
          </label>
          <label className="grid gap-1 text-sm text-muted">
            من
            <input type="date" name="from" defaultValue={from} className={`${inputClass} num w-auto`} />
          </label>
          <label className="grid gap-1 text-sm text-muted">
            لـ
            <input type="date" name="to" defaultValue={to} className={`${inputClass} num w-auto`} />
          </label>
          <button type="submit" className={buttonClass("secondary")}>
            بحث
          </button>
        </Form>
        <DataTable
          caption="سجل التعديلات"
          columns={COLUMNS}
          data={data}
          rowKey={(e) => String(e.id)}
          pathname={PATH}
          query={query}
          empty={<EmptyState title="ما في عمليات" text="ما في إشي بهالفترة أو بهالبحث. جرّبي فترة أوسع." />}
        />
      </Card>
    </>
  );
}
