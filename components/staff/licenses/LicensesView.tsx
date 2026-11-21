import Link from "next/link";
import Form from "next/form";
import { IdCard, Plus, Search } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card, KpiCard, KpiGrid } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { inputClass } from "@/components/Field";
import { FilterChips } from "@/components/FilterChips";
import { Note } from "@/components/Note";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag } from "@/components/StatusTag";
import { POLICY_STATE } from "@/components/staff/policies/PoliciesView";
import { daysLeftLabel, formatCount } from "@/lib/format";
import type { LicenseKind, LicenseRow, LicenseStateFilter, LicenseStats, Page } from "@/lib/queries/types";
import type { Query } from "@/lib/url";

// The licenses list (4.9), on the approved design: the two tabs, the numbers, the table, and the
// note that the system only reminds. Everything lives in the URL (D-35).

const PATH = "/licenses";

const STATE_CHIPS: { value: LicenseStateFilter; label: string }[] = [
  { value: "all", label: "الكل" },
  { value: "expiring", label: "قرّبت" },
  { value: "expired", label: "منتهية" },
  { value: "active", label: "سارية" },
  { value: "renewed", label: "مجددة" },
  { value: "cancelled", label: "ملغاة" },
];

export function stateTag(state: LicenseRow["state"], daysLeft: number) {
  const s = POLICY_STATE[state];
  return <StatusTag tone={s.tone}>{state === "active" || state === "expiring" || state === "expired" ? daysLeftLabel(daysLeft) : s.label}</StatusTag>;
}

export function LicensesView({
  kind,
  data,
  stats,
  query,
  q,
  state,
  canAdd,
}: {
  kind: LicenseKind;
  data: Page<LicenseRow>;
  stats: LicenseStats;
  query: Query;
  q: string;
  state: LicenseStateFilter;
  canAdd: boolean;
}) {
  const vehicle = kind === "vehicle";
  const href = (l: LicenseRow) => `/licenses/${kind}/${l.id}`;

  const columns: Column<LicenseRow>[] = [
    {
      key: "subject",
      header: vehicle ? "المركبة" : "الرخصة",
      cell: (l) => (
        <>
          <Link href={href(l)} className={`font-medium text-heading hover:underline ${vehicle ? "num" : ""}`} dir="auto">
            {l.subject}
          </Link>
          {l.detail && <div className="text-[12.5px] text-muted">{vehicle ? l.detail : `فئة ${l.detail}`}</div>}
        </>
      ),
    },
    {
      key: "customer",
      header: "العميل",
      cell: (l) => (
        <>
          <Link href={`/customers/${l.customer.id}`} className="text-heading hover:underline">
            {l.customer.name}
          </Link>
          <div className="num text-start text-[12.5px] text-muted">{l.customer.number}</div>
        </>
      ),
    },
    { key: "number", header: "رقم الرخصة", cell: (l) => (l.last4 ? <span className="num">•••• {l.last4}</span> : <span className="text-muted">—</span>) },
    { key: "expires", header: "الانتهاء", cell: (l) => <DateText value={l.expiresOn} /> },
    ...(vehicle
      ? [
          {
            key: "policy",
            header: "مربوطة ببوليصة",
            cell: (l: LicenseRow) =>
              l.policy ? (
                <Link href={`/policies/${l.policy.id}`} className="num hover:underline">
                  {l.policy.number}
                </Link>
              ) : (
                <span className="text-muted">لا</span>
              ),
          },
        ]
      : []),
    { key: "responsible", header: "المسؤول", cell: (l) => l.responsible ?? <span className="text-muted">—</span> },
    { key: "state", header: "الحالة", cell: (l) => stateTag(l.state, l.daysLeft) },
  ];

  return (
    <>
      <PageHeader
        title="الرخص"
        eyebrow="رخص المركبات والرخص الشخصية"
        actions={
          canAdd && (
            <Link href="/licenses/new" className={buttonClass("primary")}>
              <Plus className="size-4" aria-hidden="true" />
              رخصة جديدة
            </Link>
          )
        }
      />

      <FilterChips
        label="نوع الرخص"
        param="kind"
        pathname={PATH}
        query={{}}
        value={kind}
        options={[
          { value: "vehicle", label: "رخص المركبات", count: stats.vehicleTotal },
          { value: "personal", label: "الرخص الشخصية", count: stats.personalTotal },
        ]}
      />

      <KpiGrid>
        <KpiCard label="سارية" value={<span className="num">{formatCount(stats.active)}</span>} />
        <KpiCard label="بتنتهي خلال 7 أيام" value={<span className="num text-warn">{formatCount(stats.expiring)}</span>} />
        <KpiCard label="منتهية وما تجددت" value={<span className="num text-danger">{formatCount(stats.expired)}</span>} />
        <KpiCard label="تجددت هالشهر" value={<span className="num text-ok">{formatCount(stats.renewedThisMonth)}</span>} />
      </KpiGrid>

      <Card padded={false}>
        <div className="flex flex-col gap-3 px-[22px] pt-[18px] pb-3.5">
          <Form action={PATH} role="search" className="flex flex-wrap gap-2">
            {kind !== "vehicle" && <input type="hidden" name="kind" value={kind} />}
            {state !== "all" && <input type="hidden" name="state" value={state} />}
            <label className="relative min-w-0 flex-[1_1_280px]">
              <span className="sr-only">بحث بالرخص</span>
              <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-5 text-muted" aria-hidden="true" />
              <input
                type="search"
                autoComplete="off"
                name="q"
                defaultValue={q}
                placeholder={vehicle ? "اسم عميل، رقم لوحة، أو آخر أرقام الرخصة" : "اسم عميل، نوع الرخصة، أو آخر أرقامها"}
                className={`${inputClass} ps-11`}
              />
            </label>
            <button type="submit" className={buttonClass("secondary")}>
              بحث
            </button>
          </Form>
          <FilterChips label="حالة الرخصة" param="state" pathname={PATH} query={query} value={state} options={STATE_CHIPS} />
        </div>

        <DataTable
          caption={vehicle ? "رخص المركبات" : "الرخص الشخصية"}
          columns={columns}
          data={data}
          rowKey={(l) => l.id}
          pathname={PATH}
          query={query}
          empty={
            q || state !== "all" ? (
              <EmptyState icon={Search} title="ما في رخص بهالبحث أو الحالة" />
            ) : (
              <EmptyState icon={IdCard} title="لسا ما في رخص" text="أول رخصة بتنضاف من «رخصة جديدة»." />
            )
          }
        />
      </Card>

      <Note tone="info">النظام بيذكّر وبيتابع بس. التجديد الرسمي للرخصة بيصير عند الجهات المختصة، وبعدين الموظف بيسجّل التاريخ الجديد.</Note>
    </>
  );
}
