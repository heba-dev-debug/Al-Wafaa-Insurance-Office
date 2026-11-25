import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { MoneyText } from "@/components/MoneyText";
import { Note } from "@/components/Note";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag } from "@/components/StatusTag";
import { DocumentsPanel } from "@/components/staff/archive/DocumentsPanel";
import { PrintButton, ReverseButton } from "@/components/staff/finance/PaymentActions";
import { getDocumentUrl, getDocuments } from "@/lib/queries/archive";
import { getPayment } from "@/lib/queries/finance";
import { requirePermission } from "@/lib/queries/session";
import type { PaymentDetail, PaymentMethod } from "@/lib/queries/types";
import { one } from "@/lib/url";

// A payment's receipt (5.3), printable, its correction (5.4), and the receipt's photo (5.7).

export const metadata: Metadata = { title: "وصل دفعة · مكتب الوفاء" };

const METHOD: Record<PaymentMethod, string> = { cash: "نقدي", transfer: "تحويل", cheque: "شيك", card: "بطاقة" };

function methodText(p: PaymentDetail) {
  const d = p.methodDetails;
  return [METHOD[p.method], d.chequeNo && `رقم ${d.chequeNo}`, d.bank, d.dueOn && `تاريخ ${d.dueOn}`, d.reference]
    .filter(Boolean)
    .join(" · ");
}

function payerText(p: PaymentDetail) {
  if (p.payer.kind === "customer") return "العميل نفسه";
  return [p.payer.name, p.payer.relation, p.payer.phone].filter(Boolean).join(" · ");
}

export default function Page({ params, searchParams }: PageProps<"/finance/payments/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Receipt params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Receipt({ params, searchParams }: Pick<PageProps<"/finance/payments/[id]">, "params" | "searchParams">) {
  const viewer = await requirePermission("finance");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const p = await getPayment(id);
  if (!p) notFound();
  const documents = await getDocuments({ kind: "payment", id: p.id });
  // Photos show whole on the page (the receipt, the cheque); a PDF stays a tile with «فتح».
  const previews = Object.fromEntries(
    (
      await Promise.all(
        documents.filter((d) => d.mime !== "application/pdf").map(async (d) => [d.id, await getDocumentUrl(d.id)] as const),
      )
    ).filter((e): e is readonly [string, string] => Boolean(e[1])),
  );
  const canCorrect = viewer.permissions.includes("finance_correct") && !p.reversal;

  const rows: [string, ReactNode][] = [
    [
      "العميل",
      <>
        {p.customer.name} <span className="num text-muted">{p.customer.number}</span>
      </>,
    ],
    ["المبلغ", <MoneyText key="amount" value={p.amount} className="text-lg" />],
    ["الطريقة", methodText(p)],
    ["تاريخ الدفع", <DateText key="date" value={p.paidAt} style="datetime" />],
    ["مين دفع", payerText(p)],
    ["مستلم", p.receivedBy ?? "—"],
    [
      "انسجلت بالنظام",
      <>
        <DateText key="entered" value={p.enteredAt} style="datetime" />
        {p.enteredBy ? ` · ${p.enteredBy}` : ""}
      </>,
    ],
  ];
  if (p.paperRef) {
    const r = p.paperRef;
    rows.push([
      "المرجع الورقي",
      <span key="ref" className="num">
        {r.receiptNo ? `سند ${r.receiptNo} · ` : ""}دفتر {r.ledgerNumber} ص {r.page}
        {r.line ? ` س ${r.line}` : ""}
      </span>,
    ]);
  }
  else rows.push(["المرجع الورقي", <span key="ref" className="text-muted">ما انكتب رقم سند ولا دفتر</span>]);
  if (p.note) rows.push(["ملاحظات", p.note]);
  rows.push([
    "صورة السند",
    documents.length > 0 ? (
      <a key="photo" href="#attachments" className="text-heading-2 underline print:no-underline">
        {documents.length === 1 ? "في صورة مرفقة، تحت" : `في ${documents.length} مرفقات، تحت`}
      </a>
    ) : (
      <span key="photo" className="text-muted">ما في صورة لسا. ارفعيها تحت</span>
    ),
  ]);

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title={
            <>
              وصل <span className="num">{p.number}</span>
            </>
          }
          eyebrow={
            <>
              <Link href="/finance" className="hover:underline">
                الذمم والدفعات
              </Link>{" "}
              / وصل
            </>
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <PrintButton />
              <Link href={`/finance/pay?customer=${p.customer.id}`} className={buttonClass("secondary")}>
                دفعة ثانية لنفس العميل
              </Link>
            </div>
          }
        />
      </div>

      {one(query.saved) === "1" && !p.reversal && (
        <div className="print:hidden">
          <Note tone="secure" role="status">
            انحفظت الدفعة. المتبقي على العميل هلّق <MoneyText value={p.customerRemaining} />.
          </Note>
          {one(query.photo) === "failed" && (
            <div className="mt-3">
              <Note tone="warn" role="alert">
                الدفعة انحفظت، بس الصورة ما ارتفعت. ارفعيها من «صورة السند والمرفقات» تحت.
              </Note>
            </div>
          )}
        </div>
      )}

      <Card className="mx-auto w-full max-w-[640px] print:border-0">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <div className="text-lg font-semibold text-heading">مكتب الوفاء للتأمين</div>
            <div className="text-sm text-muted">وصل استلام دفعة</div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <div className="num text-lg font-semibold">{p.number}</div>
            {p.reversal && <StatusTag tone="danger">مصحّحة، ما بتنحسب</StatusTag>}
          </div>
        </div>

        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 py-4">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="m-0 min-w-0">{v}</dd>
            </div>
          ))}
        </dl>

        {p.allocations.length > 0 && (
          <table className="w-full border-collapse text-sm">
            <caption className="mb-2 text-start font-medium text-heading">على الذمم</caption>
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-2 text-start font-normal">الذمة</th>
                <th className="py-2 text-start font-normal">المبلغ</th>
                <th className="py-2 text-start font-normal">باقي عليها هلّق</th>
              </tr>
            </thead>
            <tbody>
              {p.allocations.map((a) => (
                <tr key={a.receivableId} className="border-b border-line">
                  <td className="py-2">
                    <Link href={`/finance/receivables/${a.receivableId}`} className="hover:underline print:no-underline">
                      <span className="num">{a.number}</span> · {a.description}
                    </Link>
                  </td>
                  <td className="py-2">
                    <MoneyText value={a.amount} className="font-normal" />
                  </td>
                  <td className="py-2">
                    <MoneyText value={a.remainingNow} className="font-normal" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {p.isCredit && <p className="mt-3 text-sm text-muted">جزء من الدفعة انحفظ رصيد للعميل.</p>}

        <div className="mt-4 flex items-baseline justify-between border-t border-line pt-4">
          <span className="text-muted">المتبقي على العميل</span>
          <MoneyText value={p.customerRemaining} className="text-xl" />
        </div>
      </Card>

      {p.reversal && (
        <Note tone="danger" title="هالدفعة مصحّحة">
          {p.reversal.reason} · {p.reversal.by ?? "—"} · <DateText value={p.reversal.at} style="datetime" />
        </Note>
      )}

      {canCorrect && (
        <div className="print:hidden">
          <ReverseButton paymentId={p.id} />
        </div>
      )}

      <Card id="attachments" className="print:hidden">
        <DocumentsPanel
          link={{ kind: "payment", id: p.id }}
          documents={documents}
          title="صورة السند والمرفقات"
          previews={previews}
          canUpload={viewer.role !== "followup"}
          canArchive={viewer.permissions.includes("archive") && viewer.role !== "followup"}
        />
      </Card>
    </>
  );
}
