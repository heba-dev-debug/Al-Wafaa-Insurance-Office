import Link from "next/link";
import Form from "next/form";
import { MessageCircle, Search, Settings } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card, KpiCard, KpiGrid } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { EmptyState } from "@/components/EmptyState";
import { inputClass } from "@/components/Field";
import { FilterChips } from "@/components/FilterChips";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { formatCount, formatDate } from "@/lib/format";
import type { MessageFilter, MessageRow, MessageStats, Page } from "@/lib/queries/types";
import type { Query } from "@/lib/url";

// «التنبيهات والرسائل» (6.7), on the approved design, for manual sending (6.9 waits): every
// reminder of the last 7 days, whether it went out, and what the customer answered.

const PATH = "/messages";

export function stepLabel(step: string): string {
  if (step === "first") return "قبل أسبوع";
  if (step === "reminder") return "قبل 3 أيام";
  if (step === "last") return "قبل يوم";
  if (step === "today") return "يوم الانتهاء";
  if (step === "manual") return "رسالة يدوية";
  const after = /^after_(\d+)$/.exec(step);
  if (after) return `بعد الانتهاء بـ ${after[1]} أيام`;
  return step;
}

const STATUS: Record<string, { label: string; tone: StatusTone }> = {
  scheduled: { label: "مجدولة", tone: "neutral" },
  ready: { label: "جاهزة، لسا ما انبعتت", tone: "warn" },
  sent: { label: "انبعتت", tone: "ok" },
  delivered: { label: "وصلت", tone: "ok" },
  read: { label: "انقرأت", tone: "ok" },
  no_reply: { label: "انبعتت", tone: "ok" },
  confirmed: { label: "انبعتت", tone: "ok" },
  renewal_requested: { label: "انبعتت", tone: "ok" },
  contacted: { label: "توقفت: صار تواصل", tone: "neutral" },
  failed: { label: "فشلت", tone: "danger" },
  escalated: { label: "محوّلة", tone: "danger" },
  renewed: { label: "توقفت: انجددت", tone: "neutral" },
  declined: { label: "توقفت", tone: "neutral" },
  closed: { label: "توقفت", tone: "neutral" },
};

function answerCell(m: MessageRow) {
  if (m.answer === "renew" || m.status === "renewal_requested") return <StatusTag tone="ok">بدي أجدد</StatusTag>;
  if (m.answer === "received" || m.status === "confirmed") return <StatusTag tone="ok">استلمت</StatusTag>;
  if (m.task.replied) return <StatusTag tone="ok">ردّ</StatusTag>;
  if (m.task.status === "escalated")
    return <StatusTag tone="warn">{m.task.assignedName ? `ما ردّ · محوّل لـ ${m.task.assignedName.split(" ")[0]}` : "ما ردّ · محوّل"}</StatusTag>;
  if (m.status === "ready" || m.status === "scheduled")
    return m.task.id ? (
      <Link href={`/today/${m.task.id}`} className="text-ok underline">
        ابعتيها
      </Link>
    ) : (
      <span className="text-muted">—</span>
    );
  return <span className="text-muted">لسا</span>;
}

export function MessagesView({
  data,
  stats,
  example,
  filter,
  q,
  query,
}: {
  data: Page<MessageRow>;
  stats: MessageStats;
  example: string;
  filter: MessageFilter;
  q: string;
  query: Query;
}) {
  const columns: Column<MessageRow>[] = [
    {
      key: "time",
      header: "الوقت",
      cell: (m) => <span className="num">{m.sentAt ? formatDate(m.sentAt, "datetime") : formatDate(m.scheduledFor)}</span>,
    },
    {
      key: "customer",
      header: "العميل",
      cell: (m) => (
        <Link href={`/customers/${m.customer.id}`} className="font-medium text-heading hover:underline">
          {m.customer.name}
        </Link>
      ),
    },
    {
      key: "document",
      header: "الوثيقة",
      cell: (m) => (
        <>
          {m.document.kind}
          {m.document.detail && (
            <>
              {" "}
              <bdi dir="ltr" className="num text-muted">
                {m.document.detail}
              </bdi>
            </>
          )}
        </>
      ),
    },
    { key: "step", header: "الموعد", cell: (m) => stepLabel(m.step) },
    {
      key: "status",
      header: "الحالة",
      cell: (m) => {
        const s = STATUS[m.status] ?? { label: m.status, tone: "neutral" as StatusTone };
        return <StatusTag tone={s.tone}>{s.label}</StatusTag>;
      },
    },
    { key: "answer", header: "رد العميل", cell: answerCell },
  ];

  const chips = [
    { value: "all", label: "كل الرسائل" },
    { value: "ready", label: "جاهزة للإرسال", count: stats.ready },
    { value: "sent", label: "انبعتت" },
    { value: "no_reply", label: "ما ردّوا" },
    { value: "renew", label: "طلبوا تجديد", count: stats.renew },
    { value: "escalated", label: "محوّلة للمدير", count: stats.escalated },
  ];
  const pct = (n: number) => (stats.sent > 0 ? `${Math.round((n * 100) / stats.sent)}%` : undefined);

  return (
    <>
      <PageHeader
        title="التنبيهات والرسائل"
        eyebrow="آخر 7 أيام"
        actions={
          <Link href="/settings" className={buttonClass("secondary")}>
            <Settings className="size-4" aria-hidden="true" />
            مواعيد التنبيه
          </Link>
        }
      />

      <KpiGrid>
        <KpiCard label="رسائل انبعتت" value={<span className="num">{formatCount(stats.sent)}</span>} sub="كلها واتساب، من الموظفين" />
        <KpiCard
          label="جاهزة ولسا ما انبعتت"
          value={<span className={`num ${stats.ready > 0 ? "text-warn" : ""}`}>{formatCount(stats.ready)}</span>}
          sub={stats.ready > 0 ? "بتنبعت من «شغل اليوم»" : undefined}
        />
        <KpiCard label="العميل ردّ أو أكّد" value={<span className="num">{formatCount(stats.answered)}</span>} sub={pct(stats.answered)} />
        <KpiCard label="طلبوا تجديد" value={<span className="num text-ok">{formatCount(stats.renew)}</span>} sub="من رابط التأكيد" subTone="ok" />
      </KpiGrid>

      <Card padded={false}>
        <div className="flex flex-col gap-3 px-[22px] pt-[18px] pb-3.5">
          <Form action={PATH} role="search" className="flex flex-wrap gap-2">
            {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
            <label className="relative min-w-0 flex-[1_1_280px]">
              <span className="sr-only">بحث بالرسائل</span>
              <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-5 text-muted" aria-hidden="true" />
              <input type="search" autoComplete="off" name="q" defaultValue={q} placeholder="اسم عميل، رقمه، أو تلفونه" className={`${inputClass} ps-11`} />
            </label>
            <button type="submit" className={buttonClass("secondary")}>
              بحث
            </button>
          </Form>
          <FilterChips label="حالة الرسالة" param="filter" pathname={PATH} query={query} value={filter} options={chips} />
        </div>
        <DataTable
          caption="التنبيهات والرسائل"
          columns={columns}
          data={data}
          rowKey={(m) => m.id}
          pathname={PATH}
          query={query}
          empty={<EmptyState icon={MessageCircle} title="ما في رسائل بهالفلتر" text="المحرّك بيجهّز التنبيهات كل صبح الساعة 9." />}
        />
      </Card>

      <Card>
        <h2 className="mb-3.5 text-lg font-semibold text-heading">شكل الرسالة اللي بتوصل العميل</h2>
        <div className="max-w-[440px] rounded-[14px] rounded-es-[4px] bg-ok-bg px-4 py-3.5 leading-[1.8] whitespace-pre-line text-heading">{example}</div>
        <p className="mt-3 text-[12.5px] text-muted">
          مثال بأسماء وهمية. الرابط بيفتح صفحة فيها «استلمت» و«بدي أجدد». الرسالة ما فيها رقم هوية ولا مبالغ.
        </p>
      </Card>
    </>
  );
}
