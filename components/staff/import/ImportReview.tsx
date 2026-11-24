import Link from "next/link";
import { Card, CardHeader, KpiCard, KpiGrid } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { Note } from "@/components/Note";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { Steps } from "@/components/Steps";
import { ImportActions } from "@/components/staff/import/ImportActions";
import { ImportReport } from "@/components/staff/import/ImportReport";
import { RowDecision } from "@/components/staff/import/RowDecision";
import { formatAmount, formatCount } from "@/lib/format";
import { FIELD_LABEL, JOB_STATUS_LABEL, type ImportField } from "@/lib/import";
import type { ImportIssueLevel, ImportJobDetail, ImportRowFilter, ImportRowItem, Page } from "@/lib/queries/types";
import type { Query } from "@/lib/url";

// «المراجعة» (8.5): the numbers, the rows that need a person (the reason in Arabic, from the
// database), corrections and decisions, the mapping, and the manager's commit. After the commit,
// the reconciliation report (8.6).

const STEPS = ["رفع الملف", "مطابقة الأعمدة", "التحقق والمعاينة", "الاعتماد"];
const LEVEL_TONE: Record<ImportIssueLevel, StatusTone> = { error: "danger", conflict: "danger", duplicate: "warn", warning: "neutral" };

function stepOf(job: ImportJobDetail) {
  if (job.status === "uploading") return 1;
  if (job.status === "validating" || job.status === "review") return 2;
  if (job.status === "committing") return 3;
  return 4;
}

function columns(job: ImportJobDetail, editable: boolean): Column<ImportRowItem>[] {
  const mapped = Object.values(job.mapping);
  return [
    { key: "row", header: "الصف", cell: (r) => <span className="num text-muted">{r.rowNo}</span> },
    {
      key: "name",
      header: "الاسم",
      cell: (r) =>
        r.createdIds?.customer_id ? (
          <Link href={`/customers/${r.createdIds.customer_id}`} className="font-medium text-info hover:underline" dir="auto">
            {r.values.name ?? "—"}
          </Link>
        ) : (
          <span dir="auto">{r.values.name ?? <span className="text-muted">—</span>}</span>
        ),
    },
    {
      key: "phone",
      header: "الموبايل",
      cell: (r) => (
        <span className="num" dir="ltr">
          {r.parsed.phones[0] ?? r.values.phone ?? "—"}
        </span>
      ),
    },
    {
      key: "expires",
      header: "الانتهاء",
      cell: (r) => (r.parsed.expiresOn ? <DateText value={r.parsed.expiresOn} /> : <span dir="auto">{r.values.expires_on ?? "—"}</span>),
    },
    {
      key: "money",
      header: "المطلوب / المدفوع",
      cell: (r) =>
        r.parsed.due ? (
          <span className="num whitespace-nowrap">
            {formatAmount(r.parsed.due)} / {formatAmount(r.parsed.paid ?? "0")}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: "issues",
      header: "المشكلة",
      cell: (r) =>
        r.issues.length === 0 ? (
          <span className="text-muted">—</span>
        ) : (
          <ul className="flex max-w-[340px] flex-col gap-1">
            {r.issues.map((i, n) => (
              <li key={n} className="flex flex-wrap items-center gap-1.5 text-sm">
                <StatusTag tone={LEVEL_TONE[i.level]}>{i.message}</StatusTag>
                {i.field && <span className="text-muted">{FIELD_LABEL[i.field as ImportField] ?? i.field}</span>}
                {i.value && (
                  <span className="num text-muted" dir="auto">
                    «{i.value}»
                  </span>
                )}
              </li>
            ))}
          </ul>
        ),
    },
    {
      key: "decision",
      header: "القرار",
      srOnlyHeader: true,
      cell: (r) => <RowDecision row={r} editable={editable && r.status !== "imported"} mapped={mapped} />,
    },
  ];
}

export function ImportReview({
  job,
  rows,
  filter,
  query,
  isOwner,
  yesterday,
}: {
  job: ImportJobDetail;
  rows: Page<ImportRowItem>;
  filter: ImportRowFilter;
  query: Query;
  isOwner: boolean;
  yesterday: string;
}) {
  const path = `/import/${job.id}`;
  const c = job.counts;
  const editable = job.status === "review" && !job.archived;
  const closed = job.status === "done" || job.status === "failed";
  const filters = closed
    ? [
        { value: "imported", label: "انستوردت", count: c.imported ?? 0 },
        { value: "error", label: "ما انحفظت", count: c.error ?? 0 },
        { value: "excluded", label: "مستبعدة", count: c.excluded ?? 0 },
        { value: "all", label: "الكل", count: job.rows },
      ]
    : [
        { value: "decide", label: "بدها قرار", count: job.waiting },
        { value: "error", label: "أخطاء", count: (c.error ?? 0) + (c.conflict ?? 0) },
        { value: "duplicate", label: "مكررة أو مشابهة", count: c.duplicate ?? 0 },
        { value: "valid", label: "جاهزة", count: c.valid ?? 0 },
        { value: "excluded", label: "مستبعدة", count: job.skipped + (c.excluded ?? 0) },
        { value: "all", label: "الكل", count: job.rows },
      ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="استيراد من Excel"
        eyebrow={
          <>
            <Link href="/import" className="hover:underline">
              الاستيراد
            </Link>{" "}
            / <span dir="auto">{job.fileName}</span>
            {job.sheet && <> · ورقة «{job.sheet}»</>} · <span className="num">{formatCount(job.rows)}</span> صف
          </>
        }
      />
      <Steps steps={STEPS} current={stepOf(job)} />

      {job.archived && (
        <Note tone="warn" title="الاستيراد ملغي">
          {job.archiveReason}
        </Note>
      )}
      {job.result && <ImportReport result={job.result} />}
      {!closed && !job.archived && (
        <Note tone="warn" title="لسا ولا إشي من هالملف دخل النظام">
          الملف انقرأ: {formatCount(job.rows)} صف. بس العملاء والمبالغ ما بيطلعوا بالبحث ولا بالشاشات ولا بالأرقام إلا بعد
          ما تضغطي «استيراد» على اليسار.
          {job.waiting > 0 && <> قبلها في {formatCount(job.waiting)} صف بدهم قرار: صححيهم أو استبعديهم كلهم بكبسة وحدة.</>}
        </Note>
      )}

      {!closed && (
        <KpiGrid>
          <KpiCard label="جاهزة للاستيراد" value={formatCount(Math.max(job.rows - job.waiting - job.skipped - (c.excluded ?? 0), 0))} />
          <KpiCard
            label="فيها أخطاء"
            value={formatCount((c.error ?? 0) + (c.conflict ?? 0))}
            sub={job.sums?.unreadable_amounts ? `${formatCount(job.sums.unreadable_amounts)} صف مبالغهم مش مقروءة` : "تاريخ أو رقم أو مبلغ غلط"}
            subTone="danger"
          />
          <KpiCard label="مكررة أو مشابهة" value={formatCount(c.duplicate ?? 0)} sub="بدها قرارك" />
          <KpiCard label="بدها قرار" value={formatCount(job.waiting)} sub={job.waiting ? "قبل الاعتماد" : "خلصت المراجعة"} subTone={job.waiting ? "danger" : "ok"} />
        </KpiGrid>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card padded={false}>
          <CardHeader title={closed ? "الصفوف" : "صفوف بدها مراجعة"}>
            <span className="text-sm text-muted">{JOB_STATUS_LABEL[job.status]}</span>
          </CardHeader>
          <div className="px-[22px] pb-3">
            <FilterChips options={filters} value={filter} pathname={path} query={query} />
          </div>
          <DataTable
            columns={columns(job, editable)}
            data={rows}
            rowKey={(r) => r.id}
            pathname={path}
            query={query}
            caption="صفوف الاستيراد"
            empty={<EmptyState title="ما في صفوف هون" text={filter === "decide" ? "كل الصفوف إلها قرار." : "جرّبي فلتر ثاني."} />}
          />
        </Card>

        <aside className="flex flex-col gap-6">
          <Card>
            <h2 className="mb-3 text-lg font-semibold text-heading">مطابقة الأعمدة</h2>
            <dl className="flex flex-col gap-2.5">
              {Object.entries(job.mapping)
                .filter(([, f]) => f !== "ignore")
                .map(([col, f]) => (
                  <div key={col} className="flex justify-between gap-3">
                    <dt className="text-muted" dir="auto">
                      «{col}»
                    </dt>
                    <dd className="m-0 font-medium">← {FIELD_LABEL[f as ImportField] ?? f}</dd>
                  </div>
                ))}
            </dl>
            <div className="mt-4">
              <Note tone="secure">الملف الأصلي بينحفظ زي ما هو، وما في إشي قديم بيتغيّر بدون موافقتك.</Note>
            </div>
          </Card>
          {!closed && !job.archived && (
            <Card>
              <ImportActions job={job} isOwner={isOwner} yesterday={yesterday} />
            </Card>
          )}
          {job.sums && !closed && (
            <Card>
              <h2 className="mb-3 text-lg font-semibold text-heading">مبالغ الملف زي ما هي</h2>
              {Object.entries(job.sums.by_currency).map(([cur, s]) => (
                <dl key={cur} className="grid grid-cols-2 gap-y-1.5 text-sm">
                  <dt className="text-muted">المطلوب ({cur})</dt>
                  <dd className="num m-0">{formatAmount(s.due)}</dd>
                  <dt className="text-muted">المدفوع</dt>
                  <dd className="num m-0">{formatAmount(s.paid)}</dd>
                  <dt className="text-muted">الباقي</dt>
                  <dd className="num m-0">{formatAmount(s.remaining)}</dd>
                </dl>
              ))}
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
