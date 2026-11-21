import type { ReactNode } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { MoneyText } from "@/components/MoneyText";
import { Note } from "@/components/Note";
import { StatusTag } from "@/components/StatusTag";
import { Timeline } from "@/components/Timeline";
import { PROPERTY_KINDS } from "@/lib/property-kinds";
import { CancelPolicy } from "@/components/staff/policies/CancelPolicy";
import { POLICY_STATE } from "@/components/staff/policies/PoliciesView";
import { daysLeftLabel } from "@/lib/format";
import type { Money, PolicyDetail } from "@/lib/queries/types";

// One policy (4.8), on the approved design: its data, the account with the paid bar, the renewal
// history, and its files. The reminders card joins with 6.1 and 6.7.

// "1250.50" → 125050n: whole cents, so the paid share is worked out without JS floats (D-15).
function cents(m: Money): bigint {
  const [whole, frac = ""] = m.amount.replace("-", "").split(".");
  const value = BigInt(whole || "0") * BigInt(100) + BigInt((frac + "00").slice(0, 2));
  return m.amount.startsWith("-") ? -value : value;
}
const paidPercent = (paid: Money, due: Money) => {
  const d = cents(due);
  return d > BigInt(0) ? Number((cents(paid) * BigInt(100)) / d) : 0;
};

function Field({ label, children, tone }: { label: string; children: ReactNode; tone?: "danger" }) {
  return (
    <div className="min-w-0">
      <div className="text-[12.5px] text-muted">{label}</div>
      <div className={`mt-1 font-medium ${tone === "danger" ? "text-danger" : "text-heading"}`}>{children}</div>
    </div>
  );
}

export function PolicyView({
  policy,
  canWrite,
  canPay,
  documents,
}: {
  policy: PolicyDetail;
  canWrite: boolean;
  canPay: boolean;
  documents: ReactNode;
}) {
  const state = POLICY_STATE[policy.state];
  const live = policy.status === "active" || policy.status === "awaiting_renewal";
  const subjectLabel = policy.type.subject === "vehicle" ? "المركبة" : policy.type.subject === "property" ? "العقار" : null;
  const subject = policy.vehicle
    ? [policy.vehicle.make, policy.vehicle.model, policy.vehicle.year, policy.vehicle.plate].filter(Boolean).join(" · ")
    : policy.property
      ? [PROPERTY_KINDS.find((k) => k.value === policy.property!.kind)?.label, policy.property.address, policy.property.area]
          .filter(Boolean)
          .join(" · ")
      : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <nav aria-label="مسار الصفحة" className="text-[13.5px] text-muted">
            <Link href="/policies" className="hover:underline">
              البوالص
            </Link>{" "}
            / <span className="num">{policy.number}</span>
          </nav>
          <h1 className="mt-2 flex flex-wrap items-center gap-3 text-xl font-semibold text-heading">
            تأمين {policy.type.name}
            <StatusTag tone={state.tone}>
              {policy.state === "active" || policy.state === "expiring" || policy.state === "expired" ? daysLeftLabel(policy.daysLeft) : state.label}
            </StatusTag>
          </h1>
        </div>
        {canWrite && live && (
          <div className="flex flex-wrap items-center gap-2.5">
            <CancelPolicy policyId={policy.id} />
            <Link href={`/policies/${policy.id}/renew`} className={buttonClass("primary")}>
              <RefreshCw className="size-4" aria-hidden="true" />
              تجديد
            </Link>
          </div>
        )}
      </div>

      {policy.status === "cancelled" && (
        <Note tone="danger">
          البوليصة ملغاة. السبب: {policy.cancelReason}
        </Note>
      )}
      {policy.status === "renewed" && (
        <Note tone="info">
          هاي البوليصة انجددت. الجديدة أول وحدة بتاريخ التجديدات تحت.
        </Note>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
          <Card>
            <h2 className="mb-[18px] text-lg font-semibold text-heading">بيانات البوليصة</h2>
            <div className="grid gap-x-6 gap-y-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(180px, 100%), 1fr))" }}>
              <Field label="العميل">
                <Link href={`/customers/${policy.customer.id}`} className="hover:underline">
                  {policy.customer.name}
                </Link>
              </Field>
              <Field label="رقم البوليصة">
                <span className="num">{policy.number}</span>
              </Field>
              <Field label="شركة التأمين">{policy.company.name}</Field>
              {subjectLabel && <Field label={subjectLabel}>{subject ?? "—"}</Field>}
              <Field label="تاريخ الإصدار">{policy.issuedOn ? <DateText value={policy.issuedOn} /> : "—"}</Field>
              <Field label="بداية التغطية">
                <DateText value={policy.startsOn} />
              </Field>
              <Field label="الانتهاء" tone={policy.state === "expired" ? "danger" : undefined}>
                <DateText value={policy.expiresOn} />
              </Field>
              <Field label="القسط">
                <MoneyText value={policy.premium} />
              </Field>
              <Field label="قيمة التأمين">{policy.sumInsured ? <MoneyText value={policy.sumInsured} /> : "—"}</Field>
              <Field label="سجّلها">
                {policy.createdBy ?? "—"} · <DateText value={policy.createdAt} />
              </Field>
              {policy.responsible && <Field label="المسؤول">{policy.responsible}</Field>}
              {policy.paperRefs.length > 0 && (
                <Field label="المرجع الورقي">
                  {policy.paperRefs.map((r, i) => (
                    <div key={i}>
                      دفتر <span className="num">{r.ledgerNumber}</span> · ص <span className="num">{r.page}</span>
                      {r.line ? (
                        <>
                          {" "}
                          · سطر <span className="num">{r.line}</span>
                        </>
                      ) : null}
                      {r.receiptNo ? (
                        <>
                          {" "}
                          · سند <span className="num">{r.receiptNo}</span>
                        </>
                      ) : null}
                    </div>
                  ))}
                </Field>
              )}
            </div>
            {policy.notes && <p className="mt-5 border-t border-line-2 pt-4 whitespace-pre-line text-heading-2">{policy.notes}</p>}
          </Card>

          {policy.money && (
            <Card>
              <h2 className="mb-4 text-lg font-semibold text-heading">الحساب</h2>
              {policy.money.length === 0 ? (
                <p className="text-muted">ما في ذمة على هاي البوليصة (القسط صفر).</p>
              ) : (
                policy.money.map((m) => {
                  const pct = paidPercent(m.paid, m.due);
                  return (
                    <div key={m.due.currency} className="flex flex-col gap-3">
                      <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(140px, 100%), 1fr))" }}>
                        <Field label="المطلوب من العميل">
                          <span className="text-xl">
                            <MoneyText value={m.due} />
                          </span>
                        </Field>
                        <Field label="المدفوع">
                          <span className="text-xl text-ok">
                            <MoneyText value={m.paid} />
                          </span>
                        </Field>
                        <Field label="المتبقي">
                          <span className="text-xl">
                            <MoneyText value={m.remaining} tone={cents(m.remaining) > BigInt(0) ? "danger" : undefined} />
                          </span>
                        </Field>
                      </div>
                      <div
                        className="h-2.5 overflow-hidden rounded-pill bg-line-2"
                        role="progressbar"
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`مدفوع ${pct}%`}
                      >
                        <div className="h-full rounded-pill bg-ok" style={{ width: `${Math.min(pct, 100)}%` }} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted">
                        <span>
                          مدفوع <span className="num">{pct}%</span>
                          {m.payments > 0 && (
                            <>
                              {" "}
                              على <span className="num">{m.payments}</span> {m.payments === 1 ? "دفعة" : "دفعات"}
                            </>
                          )}{" "}
                          · المتبقي محسوب تلقائيًا ·
                        </span>
                        <Link href={`/finance/statement/${policy.customer.id}`} className="underline">
                          كشف حساب العميل ←
                        </Link>
                        {canPay && cents(m.remaining) > BigInt(0) && (
                          <Link href={`/finance/pay?customer=${policy.customer.id}`} className="underline">
                            تسجيل دفعة
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </Card>
          )}

          <Card>
            <h2 className="mb-3.5 text-lg font-semibold text-heading">تاريخ التجديدات</h2>
            {policy.chain.length <= 1 ? (
              <p className="text-muted">هاي أول بوليصة بالسلسلة. لما تتجدد، الجديدة بتطلع هون.</p>
            ) : (
              <Timeline
                label="تاريخ التجديدات"
                items={policy.chain.map((c) => ({
                  id: c.id,
                  tone: c.isThis ? "current" : "default",
                  title: c.isThis ? (
                    <span className="num">
                      {c.number} · {c.startsOn.slice(0, 4)}–{c.expiresOn.slice(0, 4)}
                    </span>
                  ) : (
                    <Link href={`/policies/${c.id}`} className="num hover:underline">
                      {c.number} · {c.startsOn.slice(0, 4)}–{c.expiresOn.slice(0, 4)}
                    </Link>
                  ),
                  meta: (
                    <>
                      {c.isThis ? "هاي البوليصة" : POLICY_STATE[c.status].label} · <MoneyText value={c.premium} />
                    </>
                  ),
                }))}
              />
            )}
          </Card>
        </div>

        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-6">
          <Card>
            <h2 className="mb-3.5 text-lg font-semibold text-heading">التنبيهات</h2>
            <p className="text-muted">تنبيهات واتساب قبل الانتهاء بتطلع هون لما يجهز محرّك التنبيهات (6.1). وبتوقف لحالها أول ما تتجدد البوليصة.</p>
          </Card>
          {documents}
        </aside>
      </div>
    </div>
  );
}
