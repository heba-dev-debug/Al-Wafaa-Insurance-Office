import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { MoneyText } from "@/components/MoneyText";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag } from "@/components/StatusTag";
import { actionTag } from "@/components/staff/audit/AuditView";
import { formatCount } from "@/lib/format";
import type { AuditEntry, FinanceStats, OverviewStats } from "@/lib/queries/types";

// «لوحة الأرقام» (7.3, R-12), in the same system as «شغل اليوم»: every number is a link to the
// list behind it, with the right filter. Money and the latest changes only for who may see them.

type Tone = "danger" | "warn" | "ok" | undefined;
const TONE: Record<NonNullable<Tone>, string> = { danger: "text-danger", warn: "text-warn", ok: "text-ok" };

function Stat({ label, value, href, sub, tone }: { label: string; value: ReactNode; href: string; sub?: string; tone?: Tone }) {
  return (
    <Link
      href={href}
      className="group flex min-w-0 flex-col rounded-card border border-line bg-card px-4 py-3.5 hover:border-brand sm:px-[22px] sm:py-5"
    >
      <span className="flex items-center justify-between gap-2 text-muted">
        {label}
        <ArrowLeft className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      </span>
      <span className={`num mt-1.5 text-[22px] font-semibold sm:text-kpi ${tone ? TONE[tone] : "text-heading"}`}>{value}</span>
      {sub && <span className="mt-1 text-xs text-muted sm:text-sm">{sub}</span>}
    </Link>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-heading">{title}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(200px,1fr))] sm:gap-4">{children}</div>
    </section>
  );
}

const plus = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export function OverviewView({
  stats,
  finance,
  recent,
  show,
}: {
  stats: OverviewStats;
  finance: FinanceStats | null;
  /** null: no audit permission; "unavailable": the audit log didn't answer. */
  recent: AuditEntry[] | "unavailable" | null;
  show: { customers: boolean; policies: boolean; licenses: boolean; followup: boolean };
}) {
  const s = stats;
  const n = (x: number) => formatCount(x);

  return (
    <>
      <PageHeader title="لوحة الأرقام" eyebrow="كل رقم بيفتح القائمة اللي وراه" />

      {(show.followup || show.customers) && (
        <Section title="الشغل">
          {show.followup && (
            <Stat label="بدهم اتصال اليوم" value={n(s.followup.dueToday)} href="/today" tone={s.followup.dueToday > 0 ? "warn" : undefined} />
          )}
          {show.followup && <Stat label="محوّلة" value={n(s.followup.escalated)} href="/today?filter=escalated" sub={`${n(s.followup.toManager)} منها للمدير`} tone={s.followup.escalated > 0 ? "danger" : undefined} />}
          {show.followup && <Stat label="طلبوا تجديد" value={n(s.followup.renewRequested)} href="/today?filter=renew" tone="ok" />}
          {show.followup && <Stat label="رسائل جاهزة ولسا ما انبعتت" value={n(s.messages.ready)} href="/messages?filter=ready" tone={s.messages.ready > 0 ? "warn" : undefined} />}
          {show.customers && <Stat label="العملاء" value={n(s.customers)} href="/customers" />}
        </Section>
      )}

      {show.policies && (
        <Section title="البوالص">
          <Stat label="سارية" value={n(s.policies.active)} href="/policies?state=active" />
          <Stat label="بتنتهي خلال يومين" value={n(s.policies.within2)} href={`/policies?state=expiring&before=${plus(2)}`} tone={s.policies.within2 > 0 ? "danger" : undefined} />
          <Stat label="بتنتهي خلال أسبوع" value={n(s.policies.within7)} href="/policies?state=expiring" tone={s.policies.within7 > 0 ? "warn" : undefined} />
          <Stat label="بتنتهي خلال شهر" value={n(s.policies.within30)} href={`/policies?state=live&before=${plus(30)}`} />
          <Stat label="منتهية وما تجددت" value={n(s.policies.expired)} href="/policies?state=expired" tone={s.policies.expired > 0 ? "danger" : undefined} />
          <Stat label="بتستنى تجديد" value={n(s.policies.awaitingRenewal)} href="/policies?state=awaiting_renewal" />
          <Stat label="تجددت هالشهر" value={n(s.policies.renewedMonth)} href="/policies?state=renewed" tone="ok" />
        </Section>
      )}

      {show.licenses && (
        <Section title="الرخص">
          <Stat label="سارية" value={n(s.licenses.active)} href="/licenses?state=active" />
          <Stat label="بتنتهي خلال أسبوع" value={n(s.licenses.within7)} href="/licenses?state=expiring" tone={s.licenses.within7 > 0 ? "warn" : undefined} />
          <Stat label="بتنتهي خلال شهر" value={n(s.licenses.within30)} href="/licenses" />
          <Stat label="منتهية وما تجددت" value={n(s.licenses.expired)} href="/licenses?state=expired" tone={s.licenses.expired > 0 ? "danger" : undefined} />
        </Section>
      )}

      {finance && (
        <Section title="الفلوس">
          <Stat label="الذمم المفتوحة" value={<MoneyText value={finance.open} />} href="/finance" sub={`${n(finance.openCount)} ذمة`} />
          <Stat label="متأخرة" value={<MoneyText value={finance.overdue} />} href="/finance?filter=overdue" sub={`على ${n(finance.overdueCustomers)} عميل`} tone="danger" />
          <Stat label="مستحقة هالأسبوع" value={<MoneyText value={finance.dueThisWeek} />} href="/finance" tone="warn" />
          <Stat label="محصّل هالشهر" value={<MoneyText value={finance.collectedThisMonth} />} href="/finance/cashbox" sub={`${n(finance.paymentsToday)} دفعة اليوم`} tone="ok" />
        </Section>
      )}

      {recent && (
        <Card>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-heading">آخر العمليات</h2>
            <Link href="/audit" className="text-sm text-heading-2 underline">
              سجل التعديلات كامل
            </Link>
          </div>
          {recent === "unavailable" ? (
            <p className="text-muted">ما قدرنا نجيب آخر العمليات هلّق. باقي الأرقام فوق صحيحة.</p>
          ) : recent.length === 0 ? (
            <p className="text-muted">ما في عمليات لسا.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line-2">
              {recent.map((e) => {
                const tag = actionTag(e);
                return (
                  <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                    <StatusTag tone={tag.tone}>{tag.label}</StatusTag>
                    {e.recordRef && <bdi className="num text-heading">{e.recordRef}</bdi>}
                    <span className="ms-auto text-[12.5px] text-muted">
                      {e.staff?.name ?? "النظام"} · <DateText value={e.at} />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
