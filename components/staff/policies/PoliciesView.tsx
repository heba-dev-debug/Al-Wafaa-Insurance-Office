import Link from "next/link";
import Form from "next/form";
import { FileText, Plus, Search } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { DateField, SelectField, inputClass } from "@/components/Field";
import { FilterChips } from "@/components/FilterChips";
import { MoneyText } from "@/components/MoneyText";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { daysLeftLabel, formatCount } from "@/lib/format";
import type { Option, Page, PolicyRow, PolicySort, PolicyState, PolicyStateFilter } from "@/lib/queries/types";
import type { Query } from "@/lib/url";

// The policies list (4.6), on the approved design. Everything lives in the URL (D-35).

const PATH = "/policies";

export const POLICY_STATE: Record<PolicyState, { label: string; tone: StatusTone }> = {
  active: { label: "سارية", tone: "ok" },
  expiring: { label: "قرّبت", tone: "warn" },
  expired: { label: "منتهية", tone: "danger" },
  awaiting_renewal: { label: "بانتظار التجديد", tone: "info" },
  draft: { label: "مسودة", tone: "neutral" },
  renewed: { label: "مجددة", tone: "ok" },
  cancelled: { label: "ملغاة", tone: "neutral" },
};

const CHIP_ORDER: (PolicyState | "all")[] = ["active", "expiring", "expired", "awaiting_renewal", "draft", "cancelled", "renewed", "all"];

export function PoliciesView({
  data,
  counts,
  lookups,
  query,
  q,
  state,
  typeId,
  companyId,
  expiresBefore,
  sort,
  dir,
  showMoney,
  canAdd,
}: {
  data: Page<PolicyRow>;
  counts: Partial<Record<PolicyState, number>>;
  lookups: { types: Option[]; companies: Option[] };
  query: Query;
  q: string;
  state: PolicyStateFilter;
  typeId: string;
  companyId: string;
  expiresBefore: string;
  sort: PolicySort;
  dir: "asc" | "desc";
  showMoney: boolean;
  canAdd: boolean;
}) {
  const all = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
  const moreFilters = Boolean(typeId || companyId || expiresBefore);

  const columns: Column<PolicyRow>[] = [
    {
      key: "number",
      header: "البوليصة",
      cell: (p) => (
        <Link href={`/policies/${p.id}`} className="num font-medium text-heading hover:underline">
          {p.number}
        </Link>
      ),
    },
    {
      key: "customer",
      header: "العميل",
      sortKey: "customer",
      cell: (p) => (
        <>
          <Link href={`/customers/${p.customer.id}`} className="font-medium text-heading hover:underline">
            {p.customer.name}
          </Link>
          <div className="num text-start text-[12.5px] text-muted">{p.customer.number}</div>
        </>
      ),
    },
    { key: "type", header: "النوع", cell: (p) => p.type },
    { key: "company", header: "الشركة", cell: (p) => p.company },
    {
      key: "subject",
      header: "المركبة / العقار",
      cell: (p) => (p.subject ? <span dir="auto">{p.subject}</span> : <span className="text-muted">—</span>),
    },
    {
      key: "expires",
      header: "الانتهاء",
      sortKey: "expires",
      cell: (p) => (
        <>
          <DateText value={p.expiresOn} />
          {(p.state === "active" || p.state === "expiring" || p.state === "expired") && (
            <div className="text-[12.5px] text-muted">{daysLeftLabel(p.daysLeft)}</div>
          )}
        </>
      ),
    },
    { key: "premium", header: "القسط", sortKey: "premium", align: "end", cell: (p) => <MoneyText value={p.premium} /> },
    ...(showMoney
      ? [
          {
            key: "remaining",
            header: "المتبقي",
            align: "end" as const,
            cell: (p: PolicyRow) => (
              <MoneyText value={p.remaining} tone={p.remaining && !/^0+(\.0+)?$/.test(p.remaining.amount) ? "danger" : undefined} />
            ),
          },
        ]
      : []),
    {
      key: "state",
      header: "الحالة",
      cell: (p) => <StatusTag tone={POLICY_STATE[p.state].tone}>{POLICY_STATE[p.state].label}</StatusTag>,
    },
  ];

  return (
    <>
      <PageHeader
        title="البوالص"
        actions={
          canAdd && (
            <Link href="/policies/new" className={buttonClass("primary")}>
              <Plus className="size-4" aria-hidden="true" />
              بوليصة جديدة
            </Link>
          )
        }
        eyebrow={
          <>
            كل أنواع التأمين · <span className="num">{formatCount(all)}</span> بوليصة
          </>
        }
      />

      <Card padded={false}>
        <div className="flex flex-col gap-3 px-[22px] pt-[18px] pb-3.5">
          <Form action={PATH} role="search" className="flex flex-wrap gap-2">
            {state !== "active" && <input type="hidden" name="state" value={state} />}
            <label className="relative min-w-0 flex-[1_1_280px]">
              <span className="sr-only">بحث بالبوالص</span>
              <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-5 text-muted" aria-hidden="true" />
              <input type="search" autoComplete="off" name="q" defaultValue={q} placeholder="رقم بوليصة، لوحة، أو اسم عميل" className={`${inputClass} ps-11`} />
            </label>
            <button type="submit" className={buttonClass("secondary")}>
              بحث
            </button>
          </Form>
          <FilterChips
            label="حالة البوليصة"
            param="state"
            pathname={PATH}
            query={query}
            value={state}
            options={CHIP_ORDER.map((s) => ({
              value: s,
              label: s === "all" ? "الكل" : POLICY_STATE[s].label,
              count: s === "all" ? all : (counts[s] ?? 0),
            }))}
          />
        </div>

        <details open={moreFilters} className="border-y border-line-2 px-[22px]">
          <summary className="cursor-pointer list-none py-3 font-medium text-heading-2 [&::-webkit-details-marker]:hidden">
            فلاتر أكثر: النوع، الشركة، تاريخ الانتهاء
          </summary>
          <Form action={PATH} className="flex flex-col gap-3 pb-4">
            {q && <input type="hidden" name="q" value={q} />}
            {state !== "active" && <input type="hidden" name="state" value={state} />}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(180px,100%),1fr))] gap-3">
              <SelectField label="النوع" name="type" defaultValue={typeId} placeholder="كل الأنواع" options={lookups.types.map((t) => ({ value: t.id, label: t.name }))} />
              <SelectField label="شركة التأمين" name="company" defaultValue={companyId} placeholder="كل الشركات" options={lookups.companies.map((c) => ({ value: c.id, label: c.name }))} />
              <DateField label="تنتهي قبل" name="before" defaultValue={expiresBefore} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={buttonClass("primary", "sm")}>
                تطبيق
              </button>
              {moreFilters && (
                <Link href={PATH} className={buttonClass("secondary", "sm")}>
                  مسح الفلاتر
                </Link>
              )}
            </div>
          </Form>
        </details>

        <DataTable
          caption="البوالص"
          columns={columns}
          data={data}
          rowKey={(p) => p.id}
          pathname={PATH}
          query={query}
          sort={{ key: sort, dir }}
          empty={
            q || moreFilters ? (
              <EmptyState icon={Search} title="ما في بوالص بهالبحث أو الفلاتر" text="البحث برقم البوليصة، أو اللوحة، أو اسم العميل." />
            ) : (
              <EmptyState
                icon={FileText}
                title={all === 0 ? "لسا ما في بوالص" : "ما في بوالص بهالحالة"}
                text={all === 0 ? "أول بوليصة بتنضاف من «بوليصة جديدة» أو من ملف العميل." : undefined}
              />
            )
          }
        />
      </Card>
    </>
  );
}
