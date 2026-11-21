import Link from "next/link";
import { CalendarCheck2 } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { daysLeftLabel, formatCount } from "@/lib/format";
import type { ExpiringFilter, ExpiringRow, ExpiringStats, Page } from "@/lib/queries/types";
import { withQuery, type Query } from "@/lib/url";

// «الوثائق والرخص اللي قرّبت تنتهي» (7.4, R-12): policies and licenses together, by what needs
// doing, in the same system as «لوحة الأرقام». Every number is a filter on the list below.

const PATH = "/expiring";

const FILTERS: { value: ExpiringFilter; label: string; tone?: "danger" | "warn" | "ok" }[] = [
  { value: "soon", label: "قرّبت تنتهي", tone: "warn" },
  { value: "expired", label: "انتهت وما تجددت", tone: "danger" },
  { value: "unconfirmed", label: "وصلتهم رسالة وما أكّدوا", tone: "warn" },
  { value: "needs_call", label: "بدهم اتصال اليوم" },
  { value: "renewed", label: "تجددت آخر 30 يوم", tone: "ok" },
];
const TONE = { danger: "text-danger", warn: "text-warn", ok: "text-ok" } as const;

const docHref = (r: ExpiringRow) =>
  r.subject.type === "policy" ? `/policies/${r.subject.id}` : `/licenses/${r.subject.type === "vehicle_license" ? "vehicle" : "personal"}/${r.subject.id}`;

function contact(r: ExpiringRow) {
  if (r.answer === "renew") return <StatusTag tone="ok">بدي أجدد</StatusTag>;
  if (r.answer === "received") return <StatusTag tone="ok">استلمت</StatusTag>;
  if (r.replied) return <StatusTag tone="ok">ردّ</StatusTag>;
  if (r.messagesSent > 0) return <span className="text-muted">{r.messagesSent === 1 ? "رسالة" : `${r.messagesSent} رسائل`}، ما أكّد</span>;
  return <span className="text-muted">لسا ما وصلته رسالة</span>;
}

export function ExpiringView({
  data,
  stats,
  filter,
  days,
  query,
}: {
  data: Page<ExpiringRow>;
  stats: ExpiringStats;
  filter: ExpiringFilter;
  days: number;
  query: Query;
}) {
  const renewed = filter === "renewed";
  const columns: Column<ExpiringRow>[] = [
    {
      key: "customer",
      header: "العميل",
      cell: (r) => (
        <Link href={`/customers/${r.customer.id}`} className="font-medium text-heading hover:underline">
          {r.customer.name}
        </Link>
      ),
    },
    {
      key: "document",
      header: "الوثيقة",
      cell: (r) => (
        <Link href={docHref(r)} className="hover:underline">
          {r.subject.kind}
          {r.subject.detail && (
            <>
              {" "}
              ·{" "}
              <bdi dir="ltr" className="num text-muted">
                {r.subject.detail}
              </bdi>
            </>
          )}
        </Link>
      ),
    },
    {
      key: "expires",
      header: renewed ? "تجددت" : "الانتهاء",
      cell: (r) =>
        renewed && r.renewal ? (
          <>
            <DateText value={r.renewal.on} />
            <div className="text-[12.5px] text-muted">
              الجديدة لـ <DateText value={r.renewal.newExpiresOn} />
            </div>
          </>
        ) : (
          <>
            <DateText value={r.expiresOn} />
            <div className="mt-1">
              <StatusTag tone={(r.daysLeft < 0 ? "danger" : r.daysLeft <= 7 ? "warn" : "neutral") as StatusTone}>{daysLeftLabel(r.daysLeft)}</StatusTag>
            </div>
          </>
        ),
    },
    ...(renewed ? [] : [{ key: "contact", header: "التواصل", cell: contact }]),
    {
      key: "actions",
      header: "إجراءات",
      srOnlyHeader: true,
      cell: (r) =>
        r.task && r.task.status !== "closed" ? (
          <Link href={`/today/${r.task.id}`} className={buttonClass("secondary", "sm")}>
            النتيجة
          </Link>
        ) : (
          <Link href={docHref(r)} className={buttonClass("secondary", "sm")}>
            فتح
          </Link>
        ),
    },
  ];

  return (
    <>
      <PageHeader title="الوثائق والرخص اللي قرّبت تنتهي" eyebrow="البوالص والرخص مع بعض" />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))] sm:gap-4">
        {FILTERS.map((f) => (
          <Link
            key={f.value}
            href={withQuery(PATH, query, { filter: f.value === "soon" ? undefined : f.value, page: undefined })}
            aria-current={filter === f.value ? "true" : undefined}
            className={`flex min-w-0 flex-col rounded-card border px-4 py-3.5 sm:px-[22px] sm:py-5 ${
              filter === f.value ? "border-brand bg-card ring-1 ring-brand" : "border-line bg-card hover:border-brand"
            }`}
          >
            <span className="text-muted">{f.label}</span>
            <span className={`num mt-1.5 text-[22px] font-semibold sm:text-kpi ${f.tone && stats[f.value] > 0 ? TONE[f.tone] : "text-heading"}`}>
              {formatCount(stats[f.value])}
            </span>
          </Link>
        ))}
      </div>

      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-[22px] pt-[18px] pb-3.5">
          <h2 className="text-lg font-semibold text-heading">{FILTERS.find((f) => f.value === filter)?.label}</h2>
          {(filter === "soon" || filter === "unconfirmed") && (
            <FilterChips
              label="المدة"
              param="days"
              pathname={PATH}
              query={query}
              value={String(days)}
              options={[
                { value: "30", label: "شهر" },
                { value: "14", label: "أسبوعين" },
                { value: "7", label: "أسبوع" },
              ]}
            />
          )}
        </div>
        <DataTable
          caption="الوثائق والرخص"
          columns={columns}
          data={data}
          rowKey={(r) => `${r.subject.type}-${r.subject.id}`}
          pathname={PATH}
          query={query}
          empty={<EmptyState icon={CalendarCheck2} title="ما في وثائق بهالقائمة" />}
        />
      </Card>
    </>
  );
}
