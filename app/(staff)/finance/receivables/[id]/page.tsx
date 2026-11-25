import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Receipt } from "lucide-react";
import { ButtonLink, buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { MoneyText } from "@/components/MoneyText";
import { Note } from "@/components/Note";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { formatCount } from "@/lib/format";
import { getReceivable } from "@/lib/queries/finance";
import { requirePermission } from "@/lib/queries/session";
import type { ReceivableDetail, ReceivableStatus } from "@/lib/queries/types";
import { one } from "@/lib/url";

// One debt on the customer: what it's for, the notes as they were written, who added it and
// when, and the payments on it. Read only; the numbers come from the database (D-15, D-36).

export const metadata: Metadata = { title: "ذمة · مكتب الوفاء" };

const STATUS: Record<ReceivableStatus, { tone: StatusTone; label: string }> = {
  overdue: { tone: "danger", label: "متأخرة" },
  partial: { tone: "warn", label: "مدفوعة جزئيًا" },
  unpaid: { tone: "neutral", label: "غير مدفوعة" },
  paid: { tone: "ok", label: "مدفوعة" },
};

function statusTag(r: ReceivableDetail) {
  if (r.status === "overdue" && r.overdueDays) {
    return (
      <StatusTag tone="danger">
        متأخرة <span className="num">{formatCount(r.overdueDays)}</span> يوم
      </StatusTag>
    );
  }
  return <StatusTag tone={STATUS[r.status].tone}>{STATUS[r.status].label}</StatusTag>;
}

export default function Page({ params, searchParams }: PageProps<"/finance/receivables/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Receivable params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Receivable({ params, searchParams }: Pick<PageProps<"/finance/receivables/[id]">, "params" | "searchParams">) {
  await requirePermission("finance");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const r = await getReceivable(id);
  if (!r) notFound();

  const rows: [string, ReactNode][] = [
    [
      "العميل",
      <Link key="customer" href={`/customers/${r.customer.id}`} className="font-medium text-heading hover:underline">
        {r.customer.name} <span className="num font-normal text-muted">{r.customer.number}</span>
      </Link>,
    ],
    ["على شو", r.description],
    ["المبلغ", <MoneyText key="due" value={r.due} className="text-lg" />],
    ["المدفوع منه", <MoneyText key="paid" value={r.paid} tone="ok" />],
    ["الباقي", <MoneyText key="left" value={r.remaining} tone={r.status === "overdue" ? "danger" : undefined} className="text-lg" />],
    ["تاريخ الاستحقاق", <DateText key="dueOn" value={r.dueOn} />],
    ["الحالة", statusTag(r)],
  ];
  if (r.policy) {
    rows.push([
      "البوليصة",
      <Link key="policy" href={`/policies/${r.policy.id}`} className="num hover:underline">
        {r.policy.number}
      </Link>,
    ]);
  }
  rows.push([
    "انسجلت",
    <>
      <DateText key="created" value={r.createdAt} style="datetime" />
      {r.createdBy ? ` · ${r.createdBy}` : ""}
      {r.fromImport ? " · من ملف Excel" : ""}
    </>,
  ]);
  if (r.responsible && r.responsible !== r.createdBy) rows.push(["المسؤول عنها", r.responsible]);
  if (r.paperRef) {
    const p = r.paperRef;
    rows.push([
      "المرجع الورقي",
      <span key="ref" className="num">
        {p.receiptNo ? `سند ${p.receiptNo} · ` : ""}دفتر {p.ledgerNumber} ص {p.page}
        {p.line ? ` س ${p.line}` : ""}
      </span>,
    ]);
  }

  return (
    <>
      <PageHeader
        title={
          <>
            ذمة <span className="num">{r.number}</span>
          </>
        }
        eyebrow={
          <>
            <Link href="/finance" className="hover:underline">
              الذمم والدفعات
            </Link>{" "}
            /{" "}
            <Link href={`/customers/${r.customer.id}`} className="hover:underline">
              {r.customer.name}
            </Link>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {r.status !== "paid" && !r.archived && (
              <ButtonLink
                href={`/finance/pay?customer=${r.customer.id}&receivable=${r.id}`}
                variant="primary"
                icon={<Receipt className="size-4" aria-hidden="true" />}
              >
                دفعة على هالذمة
              </ButtonLink>
            )}
            <Link href={`/finance/statement/${r.customer.id}`} className={buttonClass("secondary")}>
              كشف الحساب
            </Link>
          </div>
        }
      />

      {one(query.saved) === "1" && (
        <Note tone="secure" role="status">
          انضاف الدين على العميل، وصار ضمن المتبقي عليه. المتبقي على هالذمة <MoneyText value={r.remaining} />.
        </Note>
      )}

      {r.archived && (
        <Note tone="danger" title="هالذمة مؤرشفة، ما بتنحسب">
          {r.archived.reason ?? "—"} · {r.archived.by ?? "—"} · <DateText value={r.archived.at} style="datetime" />
        </Note>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <Card className="min-w-0 flex-[999_1_480px]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k}</dt>
                <dd className="m-0 min-w-0">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card className="flex min-w-0 flex-[1_1_300px] flex-col gap-3">
          <h2 className="text-lg font-semibold text-heading">الملاحظات</h2>
          {r.notes ? (
            <p className="whitespace-pre-line break-words">{r.notes}</p>
          ) : (
            <p className="text-muted">ما انكتبت ملاحظات على هالذمة.</p>
          )}
        </Card>
      </div>

      <Card padded={false}>
        <h2 className="px-[22px] pt-5 pb-3 text-lg font-semibold text-heading">
          الدفعات عليها <span className="num text-base font-normal text-muted">({formatCount(r.payments.length)})</span>
        </h2>
        {r.payments.length === 0 ? (
          <p className="px-[22px] pb-5 text-muted">لسا ما انْدفع عليها إشي.</p>
        ) : (
          <div className="overflow-x-auto px-[22px] pb-5">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th className="py-2 text-start font-normal">الوصل</th>
                  <th className="py-2 text-start font-normal">التاريخ</th>
                  <th className="py-2 text-start font-normal">على هالذمة</th>
                </tr>
              </thead>
              <tbody>
                {r.payments.map((p) => (
                  <tr key={p.paymentId} className="border-b border-line">
                    <td className="py-2">
                      <Link href={`/finance/payments/${p.paymentId}`} className={`num font-medium hover:underline ${p.reversed ? "line-through" : ""}`}>
                        {p.number}
                      </Link>
                      {p.reversed && (
                        <>
                          {" "}
                          <StatusTag tone="danger">مصحّحة</StatusTag>
                        </>
                      )}
                    </td>
                    <td className="py-2">
                      <DateText value={p.paidAt} style="datetime" />
                    </td>
                    <td className="py-2">
                      <MoneyText value={p.amount} tone={p.reversed ? undefined : "ok"} className={`font-normal ${p.reversed ? "line-through" : ""}`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
