import Link from "next/link";
import Form from "next/form";
import { FileText, Receipt } from "lucide-react";
import { ButtonLink, buttonClass } from "@/components/Button";
import { Card, CardHeader, KpiCard, KpiGrid } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { inputClass } from "@/components/Field";
import { MoneyText } from "@/components/MoneyText";
import { Note } from "@/components/Note";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag } from "@/components/StatusTag";
import { PrintButton } from "@/components/staff/finance/PaymentActions";
import { formatCount } from "@/lib/format";
import type { Page, PaymentMethod, StatementKindFilter, StatementLine, StatementTotals } from "@/lib/queries/types";
import type { Query } from "@/lib/url";

// The customer statement (5.8, R-7): every line from the first day, the balance after each from
// the database. A reversed payment stays, struck through, with its correction under it.

const KINDS: { value: StatementKindFilter; label: string }[] = [
  { value: "all", label: "كل الحركات" },
  { value: "payments", label: "الدفعات بس" },
  { value: "receivables", label: "الذمم" },
  { value: "corrections", label: "التصحيحات" },
];

const METHOD: Record<PaymentMethod, string> = { cash: "نقدي", transfer: "تحويل", cheque: "شيك", card: "بطاقة" };

function what(l: StatementLine) {
  switch (l.kind) {
    case "receivable":
      return (
        <>
          <Link href={`/finance/receivables/${l.id}`} className="font-medium hover:underline">
            ذمة <span className="num">{l.ref}</span>
          </Link>
          {l.description && <div className="text-[12.5px] text-muted">{l.description}</div>}
        </>
      );
    case "reversal":
      return (
        <>
          <StatusTag tone="danger">تصحيح</StatusTag> <span className="num">{l.ref}</span>
          {l.reason && <div className="text-[12.5px] text-danger">{l.reason}</div>}
        </>
      );
    default: {
      const reversed = l.kind === "reversed_payment";
      return (
        <>
          <Link href={`/finance/payments/${l.paymentId}`} className={`font-medium hover:underline ${reversed ? "line-through" : ""}`}>
            دفعة <span className="num">{l.ref}</span>
          </Link>
          {reversed && (
            <>
              {" "}
              <StatusTag tone="danger">مصحّحة</StatusTag>
            </>
          )}
          {l.allocations && <div className="num text-[12.5px] text-muted">على {l.allocations}</div>}
        </>
      );
    }
  }
}

function methodText(l: StatementLine) {
  if (!l.method || l.kind === "reversal") return <span className="text-muted">—</span>;
  const d = l.methodDetails ?? {};
  return [METHOD[l.method], d.chequeNo && `شيك ${d.chequeNo}`, d.bank].filter(Boolean).join(" · ");
}

function who(l: StatementLine) {
  if (l.kind === "receivable") return l.staff ? <span className="text-muted">سجّلها {l.staff}</span> : "—";
  if (l.kind === "reversal") return <span className="text-muted">صحّحها {l.staff ?? "—"}</span>;
  const payer = l.payer?.kind === "other" ? `${l.payer.name}${l.payer.relation ? ` (${l.payer.relation})` : ""}` : "العميل";
  return (
    <>
      {payer} ← {l.staff ?? "—"}
    </>
  );
}

function paperText(l: StatementLine) {
  const r = l.paperRef;
  if (!r) return <span className="text-muted">—</span>;
  return (
    <span className="num">
      {r.receiptNo ? `سند ${r.receiptNo} · ` : ""}دفتر {r.ledgerNumber} ص {r.page}
    </span>
  );
}

const COLUMNS: Column<StatementLine>[] = [
  { key: "at", header: "التاريخ", cell: (l) => <DateText value={l.at} style="datetime" /> },
  { key: "what", header: "الحركة", cell: what },
  { key: "debit", header: "عليه", cell: (l) => (l.debit ? <MoneyText value={l.debit} tone="danger" className="font-normal" /> : null) },
  {
    key: "credit",
    header: "دفع",
    cell: (l) =>
      l.credit ? (
        <MoneyText value={l.credit} tone={l.kind === "payment" ? "ok" : undefined} className={`font-normal ${l.kind === "reversed_payment" ? "line-through" : ""}`} />
      ) : null,
  },
  {
    key: "balance",
    header: "الرصيد بعدها",
    cell: (l) => (l.balanceAfter ? <MoneyText value={l.balanceAfter} /> : <span className="text-muted">ما بتنحسب</span>),
  },
  { key: "method", header: "الطريقة", cell: methodText },
  { key: "who", header: "مين دفع ← مين استلم", cell: who },
  { key: "paper", header: "المرجع الورقي", cell: paperText },
];

export function StatementView({
  customer,
  totals,
  data,
  query,
  kind,
  from,
  to,
  method,
}: {
  customer: { id: string; number: string; name: string };
  totals: StatementTotals[];
  data: Page<StatementLine>;
  query: Query;
  kind: StatementKindFilter;
  from: string;
  to: string;
  method: PaymentMethod | "";
}) {
  const path = `/finance/statement/${customer.id}`;
  const filtered = Boolean(from || to || method);
  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title={<>كشف حساب: {customer.name}</>}
          eyebrow={
            <>
              <Link href="/customers" className="hover:underline">
                العملاء
              </Link>{" "}
              /{" "}
              <Link href={`/customers/${customer.id}`} className="hover:underline">
                {customer.name}
              </Link>{" "}
              / كشف الحساب
            </>
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <PrintButton label="طباعة / PDF" />
              <ButtonLink href={`/finance/pay?customer=${customer.id}`} variant="primary" icon={<Receipt className="size-4" aria-hidden="true" />}>
                تسجيل دفعة
              </ButtonLink>
            </div>
          }
        />
      </div>
      <div className="hidden print:block">
        <div className="text-lg font-semibold">مكتب الوفاء للتأمين · كشف حساب</div>
        <div>
          {customer.name} · <span className="num">{customer.number}</span>
        </div>
      </div>

      {totals.map((t) => (
          <KpiGrid key={t.currency}>
            <KpiCard label="المستحق" value={<MoneyText value={t.due} compact />} />
            <KpiCard label="المدفوع" value={<MoneyText value={t.paid} compact tone="ok" />} sub={<>{formatCount(t.payments)} دفعة</>} />
            <KpiCard
              dark
              label="المتبقي"
              value={<MoneyText value={t.remaining} compact />}
              sub={t.reversals ? <>{formatCount(t.reversals)} تصحيح</> : undefined}
            />
            {t.credit.amount !== "0.00" && <KpiCard label="رصيد للعميل" value={<MoneyText value={t.credit} compact tone="ok" />} />}
          </KpiGrid>
      ))}

      <Card padded={false}>
        <CardHeader
          title={
            <>
              الحركات <span className="num text-base font-normal text-muted">({formatCount(data.total)})</span>
            </>
          }
        >
          <div className="print:hidden">
            <FilterChips options={KINDS} value={kind} pathname={path} query={query} />
          </div>
        </CardHeader>

        <details className="border-b border-line px-[22px] pb-4 print:hidden" open={filtered}>
          <summary className="cursor-pointer py-1 text-sm text-heading">فلاتر أكثر: الفترة وطريقة الدفع</summary>
          <Form action={path} className="mt-3 flex flex-wrap items-end gap-3">
            {kind !== "all" && <input type="hidden" name="kind" value={kind} />}
            <label className="flex flex-col gap-1 text-sm">
              من
              <input type="date" name="from" defaultValue={from} className={`${inputClass} num w-auto`} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              لحد
              <input type="date" name="to" defaultValue={to} className={`${inputClass} num w-auto`} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              الطريقة
              <select name="method" defaultValue={method} className={`${inputClass} w-auto pe-3`}>
                <option value="">الكل</option>
                {(Object.keys(METHOD) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {METHOD[m]}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={buttonClass("secondary")}>
              طبّقي
            </button>
            {filtered && (
              <Link href={kind === "all" ? path : `${path}?kind=${kind}`} className={buttonClass("secondary")}>
                مسح الفلاتر
              </Link>
            )}
          </Form>
        </details>

        <DataTable
          caption="كشف الحساب"
          columns={COLUMNS}
          data={data}
          rowKey={(l) => `${l.kind}-${l.id}`}
          pathname={path}
          query={query}
          empty={<EmptyState icon={FileText} title="ما في حركات" text={filtered || kind !== "all" ? "ما في حركات بهالفلتر." : "ما على العميل ذمم ولا دفع إشي لسا."} />}
          footer={<span className="text-muted">الأقدم فوق</span>}
        />
      </Card>

      <div className="print:hidden">
        <Note tone="info">
          ولا حركة بتنمسح من الكشف. الدفعة الغلط بتضل ظاهرة مشطوبة، وتحتها التصحيح ومين عمله وليش.
        </Note>
      </div>
    </>
  );
}
