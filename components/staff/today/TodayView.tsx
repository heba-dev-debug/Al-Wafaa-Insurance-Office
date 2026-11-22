import Link from "next/link";
import { CheckCircle2, Phone } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card, KpiCard, KpiGrid } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { MoneyText } from "@/components/MoneyText";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { WhatsAppButtons } from "@/components/staff/today/WhatsAppButtons";
import { daysLeftLabel, formatCount } from "@/lib/format";
import type { ContactOutcome, FinanceStats, FollowUpFilter, FollowUpRow, FollowUpStats, Page } from "@/lib/queries/types";
import { withQuery, type Query } from "@/lib/url";

// «شغل اليوم» (6.2), on the approved design: the greeting, the four numbers, and who to contact
// today, highest priority first (expired, then no reply, then the closest). The WhatsApp buttons
// and the call result join each row with 6.3 and 6.4.

const PATH = "/today";

export const OUTCOME: Record<ContactOutcome, string> = {
  will_renew: "رح يجدد",
  no_answer: "ما ردّ",
  remind_later: "ذكّرني بعدين",
  renewed_elsewhere: "جدّد بمكان ثاني",
  declined: "مش رح يجدد",
  wrong_number: "الرقم غلط",
};

const subjectHref = (r: FollowUpRow) =>
  r.subject.type === "policy" ? `/policies/${r.subject.id}` : `/licenses/${r.subject.type === "vehicle_license" ? "vehicle" : "personal"}/${r.subject.id}`;

function tone(r: FollowUpRow): StatusTone {
  if (r.daysLeft < 0) return "danger";
  if (r.daysLeft <= 3) return "warn";
  return "neutral";
}

/** "3 رسائل، ما ردّ" — what has happened so far, in one line. */
export function contactSummary(r: FollowUpRow): string {
  if (r.renewalRequested) return "طلب التجديد بالرابط";
  if (r.lastContact) return `آخر اتصال: ${OUTCOME[r.lastContact.outcome]}`;
  if (r.replied) return "ردّ على الرسالة";
  if (!r.customer.whatsappConsent) return "بدون موافقة على واتساب: اتصال";
  if (!r.customer.phone) return "ما إله رقم";
  if (r.messagesSent === 0) return "الرسالة جاهزة اليوم";
  const sent = r.messagesSent === 1 ? "رسالة" : r.messagesSent === 2 ? "رسالتين" : `${r.messagesSent} رسائل`;
  return r.unanswered > 0 ? `${sent}، ما ردّ` : sent;
}

const phoneText = (phone: string | null) => (phone ? <span className="num text-start" dir="ltr">{phone}</span> : <span className="text-muted">ما في رقم</span>);

export function TodayView({
  greeting,
  dateLabel,
  data,
  stats,
  finance,
  filter,
  mine,
  query,
}: {
  greeting: string;
  dateLabel: string;
  data: Page<FollowUpRow>;
  stats: FollowUpStats;
  finance: FinanceStats | null;
  filter: FollowUpFilter;
  mine: boolean;
  query: Query;
}) {
  const columns: Column<FollowUpRow>[] = [
    {
      key: "customer",
      header: "العميل",
      cell: (r) => (
        <>
          <Link href={`/customers/${r.customer.id}`} className="font-medium text-heading hover:underline">
            {r.customer.name}
          </Link>
          <div className="text-[12.5px] text-muted">{phoneText(r.customer.phone)}</div>
        </>
      ),
    },
    {
      key: "document",
      header: "الوثيقة",
      cell: (r) => (
        <Link href={subjectHref(r)} className="hover:underline">
          {r.subject.kind}
          {r.subject.detail && (
            <>
              {" "}
              · <bdi dir="ltr" className="num text-muted">{r.subject.detail}</bdi>
            </>
          )}
        </Link>
      ),
    },
    {
      key: "expires",
      header: "الانتهاء وآخر تواصل",
      cell: (r) => (
        <>
          <StatusTag tone={tone(r)}>{daysLeftLabel(r.daysLeft)}</StatusTag>
          {r.status === "escalated" && (
            <span className="ms-1.5">
              <StatusTag tone="danger">{r.managerEscalated ? "للمدير" : "محوّلة"}</StatusTag>
            </span>
          )}
          <div className="mt-1 text-[12.5px] text-muted">{contactSummary(r)}</div>
        </>
      ),
    },
    {
      key: "assigned",
      header: "المسؤول",
      cell: (r) => r.assignedTo?.name ?? <span className="text-muted">—</span>,
    },
    {
      key: "actions",
      header: "إجراءات",
      srOnlyHeader: true,
      cell: (r) => (
        <div className="flex items-start gap-2">
          <WhatsAppButtons followUpId={r.id} canMessage={r.customer.whatsappConsent} hasPhone={Boolean(r.customer.phone)} />
          <Link href={`/today/${r.id}`} className={buttonClass("secondary", "sm")}>
            النتيجة
          </Link>
          {r.renewalRequested && (
            <Link href={subjectHref(r)} className={buttonClass("secondary", "sm", "border-ok/30 bg-ok-bg text-ok")}>
              جدّد الآن
            </Link>
          )}
        </div>
      ),
    },
  ];

  const chips = [
    { value: "all", label: "الكل", count: stats.dueToday },
    { value: "expired", label: "انتهت", count: stats.dueExpired },
    { value: "no_reply", label: "ما ردّوا", count: stats.noReply },
    { value: "expiring", label: "قرّبت", count: stats.expiring },
    ...(stats.renew > 0 ? [{ value: "renew", label: "بدهم يجددوا", count: stats.renew }] : []),
    ...(stats.escalated > 0 ? [{ value: "escalated", label: "محوّلة", count: stats.escalated }] : []),
  ];

  return (
    <>
      <PageHeader title={greeting} eyebrow={dateLabel} />

      <KpiGrid>
        <KpiCard
          label="بدهم اتصال اليوم"
          value={<span className="num">{formatCount(stats.dueToday)}</span>}
          sub={stats.dueExpired > 0 ? `${formatCount(stats.dueExpired)} منهم انتهت وثيقتهم` : undefined}
          subTone="danger"
        />
        <KpiCard
          label="بتنتهي خلال 7 أيام"
          value={<span className="num">{formatCount(stats.expiring7Policies + stats.expiring7Licenses)}</span>}
          sub={`${formatCount(stats.expiring7Policies)} بوليصة · ${formatCount(stats.expiring7Licenses)} رخصة`}
        />
        {finance ? (
          <>
            <KpiCard
              label="ذمم متأخرة"
              value={<MoneyText value={finance.overdue} />}
              sub={`على ${formatCount(finance.overdueCustomers)} عميل`}
            />
            <KpiCard
              dark
              label="محصّل هالشهر"
              value={<MoneyText value={finance.collectedThisMonth} />}
              sub={`${formatCount(finance.paymentsToday)} دفعة اليوم`}
            />
          </>
        ) : (
          <>
            <KpiCard label="محوّلة إلك" value={<span className="num">{formatCount(stats.mine)}</span>} />
            <KpiCard label="بدهم يجددوا" value={<span className="num text-ok">{formatCount(stats.renew)}</span>} />
          </>
        )}
      </KpiGrid>

      <Card padded={false}>
        <div className="flex flex-col gap-3 px-[22px] pt-[18px] pb-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-heading">مين لازم نتصل فيه اليوم</h2>
            <Link
              href={withQuery(PATH, query, { mine: mine ? undefined : "1", page: undefined })}
              className={buttonClass(mine ? "primary" : "secondary", "sm")}
              aria-pressed={mine}
            >
              {mine ? "مهامي بس" : "كل المهام"}
            </Link>
          </div>
          <FilterChips label="حالة المتابعة" param="filter" pathname={PATH} query={query} value={filter} options={chips} />
        </div>

        {/* Phones: cards. */}
        <ul className="divide-y divide-line border-t border-line md:hidden">
          {data.rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1.5 px-[22px] py-4">
              <div className="flex items-start justify-between gap-3">
                <Link href={`/customers/${r.customer.id}`} className="font-medium text-heading hover:underline">
                  {r.customer.name}
                </Link>
                <StatusTag tone={tone(r)}>{daysLeftLabel(r.daysLeft)}</StatusTag>
              </div>
              <Link href={subjectHref(r)} className="text-heading-2 hover:underline">
                {r.subject.kind}
                {r.subject.detail && (
                  <>
                    {" "}
                    · <bdi dir="ltr" className="num">{r.subject.detail}</bdi>
                  </>
                )}
              </Link>
              <div className="flex flex-wrap items-center gap-x-3 text-[12.5px] text-muted">
                <span>{contactSummary(r)}</span>
                <span className="inline-flex items-center gap-1">
                  <Phone className="size-3.5" aria-hidden="true" />
                  {phoneText(r.customer.phone)}
                </span>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <WhatsAppButtons followUpId={r.id} canMessage={r.customer.whatsappConsent} hasPhone={Boolean(r.customer.phone)} />
                <Link href={`/today/${r.id}`} className={buttonClass("secondary", "sm")}>
                  النتيجة
                </Link>
              </div>
            </li>
          ))}
        </ul>

        <div className="hidden md:block">
          <DataTable
            caption="مين لازم نتصل فيه اليوم"
            columns={columns}
            data={data}
            rowKey={(r) => r.id}
            pathname={PATH}
            query={query}
            footer={<span>مرتّبة حسب الأولوية: المنتهي أول</span>}
            empty={
              <EmptyState
                icon={CheckCircle2}
                title={filter === "all" && !mine ? "ما في حدا لازم نتصل فيه اليوم" : "ما في حالات بهالفلتر"}
                text={filter === "all" && !mine ? "المحرّك بيضيف الحالات كل صبح الساعة 9." : undefined}
              />
            }
          />
        </div>
        {data.rows.length === 0 && (
          <div className="md:hidden">
            <EmptyState icon={CheckCircle2} title="ما في حدا لازم نتصل فيه اليوم" />
          </div>
        )}
      </Card>
    </>
  );
}
