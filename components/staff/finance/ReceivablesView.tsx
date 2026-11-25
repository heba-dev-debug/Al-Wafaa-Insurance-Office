import Link from "next/link";
import Form from "next/form";
import { Banknote, Receipt, Search, Wallet } from "lucide-react";
import { ButtonLink, buttonClass } from "@/components/Button";
import { Card, CardHeader, KpiCard, KpiGrid } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { inputClass } from "@/components/Field";
import { MoneyText } from "@/components/MoneyText";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { formatCount } from "@/lib/format";
import type { FinanceStats, Page, ReceivableFilter, ReceivableRow, ReceivableSort, ReceivableStatus } from "@/lib/queries/types";
import { withQuery, type Query } from "@/lib/url";

// Receivables (5.1): the numbers, then the list. Search, filter, sort and page live in the URL.

const PATH = "/finance";

const FILTERS: { value: ReceivableFilter; label: string }[] = [
  { value: "open", label: "كل المفتوحة" },
  { value: "overdue", label: "متأخرة" },
  { value: "partial", label: "مدفوعة جزئيًا" },
  { value: "unpaid", label: "غير مدفوعة" },
  { value: "paid", label: "مدفوعة بالكامل" },
  { value: "all", label: "الكل" },
];

const SORTS: { value: ReceivableSort; label: string }[] = [
  { value: "due", label: "الأقدم استحقاقًا" },
  { value: "remaining", label: "الأكبر متبقي" },
  { value: "number", label: "الأحدث" },
];

const STATUS: Record<ReceivableStatus, { tone: StatusTone; label: string }> = {
  overdue: { tone: "danger", label: "متأخرة" },
  partial: { tone: "warn", label: "مدفوعة جزئيًا" },
  unpaid: { tone: "neutral", label: "غير مدفوعة" },
  paid: { tone: "ok", label: "مدفوعة" },
};

function statusTag(r: ReceivableRow) {
  const s = STATUS[r.status];
  if (r.status === "overdue" && r.overdueDays) {
    return (
      <StatusTag tone="danger">
        متأخرة <span className="num">{formatCount(r.overdueDays)}</span> يوم
      </StatusTag>
    );
  }
  return <StatusTag tone={s.tone}>{s.label}</StatusTag>;
}

const COLUMNS: Column<ReceivableRow>[] = [
  {
    key: "number",
    header: "رقم الذمة",
    cell: (r) => (
      <Link href={`/finance/receivables/${r.id}`} className="num font-semibold text-heading hover:underline">
        {r.number}
      </Link>
    ),
  },
  {
    key: "customer",
    header: "العميل",
    cell: (r) => (
      <>
        <Link href={`/customers/${r.customer.id}`} className="font-medium text-heading hover:underline">
          {r.customer.name}
        </Link>
        <Link href={`/finance/receivables/${r.id}`} className="block max-w-[260px] truncate text-[12.5px] text-muted hover:underline">
          {r.description}
        </Link>
      </>
    ),
  },
  { key: "due", header: "المستحق", cell: (r) => <MoneyText value={r.due} className="font-normal" /> },
  { key: "paid", header: "المدفوع", cell: (r) => <MoneyText value={r.paid} tone="ok" className="font-normal" /> },
  {
    key: "remaining",
    header: "المتبقي",
    cell: (r) => <MoneyText value={r.remaining} tone={r.status === "overdue" ? "danger" : undefined} />,
  },
  { key: "dueOn", header: "الاستحقاق", cell: (r) => <DateText value={r.dueOn} /> },
  { key: "status", header: "الحالة", cell: statusTag },
  {
    key: "action",
    header: "إجراء",
    srOnlyHeader: true,
    cell: (r) =>
      r.status === "paid" ? null : (
        <Link
          href={`/finance/pay?customer=${r.customer.id}&receivable=${r.id}`}
          className={buttonClass("secondary", "sm")}
          aria-label={`دفعة على ${r.number}`}
        >
          دفعة
        </Link>
      ),
  },
];

function Kpis({ stats }: { stats: FinanceStats[] }) {
  // Shekel first (the default currency, D-14), others below it only if they're in use.
  const list = stats.length ? stats : [null];
  return (
    <>
      {list.map((s, i) => (
        <KpiGrid key={s?.currency ?? i}>
          <KpiCard
            label="إجمالي الذمم المفتوحة"
            value={<MoneyText value={s?.open ?? { amount: "0", currency: "ILS" }} compact className="font-semibold" />}
            sub={<>{formatCount(s?.openCount ?? 0)} ذمة</>}
          />
          <KpiCard
            label="متأخرة"
            value={<MoneyText value={s?.overdue ?? { amount: "0", currency: "ILS" }} compact tone="danger" />}
            sub={<>{formatCount(s?.overdueCustomers ?? 0)} عميل</>}
            subTone="danger"
          />
          <KpiCard label="مستحقة هالأسبوع" value={<MoneyText value={s?.dueThisWeek ?? { amount: "0", currency: "ILS" }} compact />} />
          <KpiCard
            dark
            label="محصّل هالشهر"
            value={<MoneyText value={s?.collectedThisMonth ?? { amount: "0", currency: "ILS" }} compact />}
            sub={<>اليوم: {formatCount(s?.paymentsToday ?? 0)} دفعة</>}
          />
        </KpiGrid>
      ))}
    </>
  );
}

export function ReceivablesView({
  data,
  stats,
  query,
  q,
  filter,
  sort,
  rates,
}: {
  rates?: React.ReactNode;
  data: Page<ReceivableRow>;
  stats: FinanceStats[];
  query: Query;
  q: string;
  filter: ReceivableFilter;
  sort: ReceivableSort;
}) {
  return (
    <>
      <PageHeader
        title="الذمم والدفعات"
        eyebrow="المستحق والمحصّل والمتبقي"
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/finance/cashbox" icon={<Wallet className="size-4" aria-hidden="true" />}>
              صندوق اليوم
            </ButtonLink>
            <ButtonLink href="/finance/pay" variant="primary" icon={<Receipt className="size-4" aria-hidden="true" />}>
              تسجيل دفعة
            </ButtonLink>
          </div>
        }
      />

      <Kpis stats={stats} />

      {rates}

      <Card padded={false}>
        <CardHeader
          title={
            <>
              الذمم <span className="num text-base font-normal text-muted">({formatCount(data.total)})</span>
            </>
          }
        >
          <FilterChips options={FILTERS} value={filter} pathname={PATH} query={query} />
        </CardHeader>

        <Form action={PATH} className="flex flex-wrap items-center gap-2 px-[22px] pb-4" role="search">
          {filter !== "open" && <input type="hidden" name="filter" value={filter} />}
          {sort !== "due" && <input type="hidden" name="sort" value={sort} />}
          <label className="relative min-w-0 flex-[1_1_280px]">
            <span className="sr-only">بحث بالذمم</span>
            <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-5 text-muted" aria-hidden="true" />
            <input
              type="search"
              autoComplete="off"
              name="q"
              defaultValue={q}
              placeholder="اسم عميل، رقم عميل، أو رقم ذمة"
              className={`${inputClass} ps-11`}
            />
          </label>
          <button type="submit" className={buttonClass("secondary")}>
            بحث
          </button>
          {q && (
            <Link href={withQuery(PATH, query, { q: undefined, page: undefined })} className={buttonClass("secondary")}>
              مسح البحث
            </Link>
          )}
          <nav aria-label="ترتيب" className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-muted">ترتيب:</span>
            {SORTS.map((s) => (
              <Link
                key={s.value}
                href={withQuery(PATH, query, { sort: s.value === "due" ? undefined : s.value, page: undefined })}
                aria-current={s.value === sort ? "true" : undefined}
                className={`rounded-pill px-2.5 py-1 ${s.value === sort ? "bg-brand text-on-brand" : "text-heading hover:bg-line/50"}`}
              >
                {s.label}
              </Link>
            ))}
          </nav>
        </Form>

        <DataTable
          caption="الذمم"
          columns={COLUMNS}
          data={data}
          rowKey={(r) => r.id}
          pathname={PATH}
          query={query}
          empty={
            q ? (
              <EmptyState icon={Search} title={`ما في ذمة بـ «${q}»`} text="البحث بيشتغل باسم العميل أو رقمه، أو برقم الذمة." />
            ) : (
              <EmptyState
                icon={Banknote}
                title={filter === "open" ? "ما في ذمم مفتوحة" : "ما في ذمم بهالفلتر"}
                text="الذمة بتنعمل لحالها مع البوليصة الجديدة، وهون بتبيّن لحد ما تندفع."
              />
            )
          }
        />
      </Card>
    </>
  );
}
