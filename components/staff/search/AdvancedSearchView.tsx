import Link from "next/link";
import Form from "next/form";
import { SearchX } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { DateField, SelectField, TextField } from "@/components/Field";
import { FilterChips } from "@/components/FilterChips";
import { MoneyText } from "@/components/MoneyText";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag } from "@/components/StatusTag";
import { POLICY_STATE } from "@/components/staff/policies/PoliciesView";
import { formatCount } from "@/lib/format";
import type { Money, Option, Page, PolicyState } from "@/lib/queries/types";
import type { Query } from "@/lib/url";

// Advanced search (7.2, R-13): several criteria together. Two tabs: policies with their customers,
// and payments (with finance). Everything in the URL, so a search can be shared or kept.

const PATH = "/search";
type Row = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const METHOD: Record<string, string> = { cash: "نقدي", cheque: "شيك", transfer: "تحويل", card: "بطاقة" };

const STATES = [
  { value: "all", label: "كل الحالات" },
  { value: "active", label: "سارية" },
  { value: "expiring", label: "قرّبت" },
  { value: "expired", label: "منتهية" },
  { value: "awaiting_renewal", label: "بانتظار التجديد" },
  { value: "renewed", label: "مجددة" },
  { value: "cancelled", label: "ملغاة" },
];

const policyColumns: Column<Row>[] = [
  {
    key: "number",
    header: "البوليصة",
    cell: (r) => (
      <Link href={`/policies/${s(r.id)}`} className="num font-medium text-heading hover:underline">
        {s(r.number)}
      </Link>
    ),
  },
  {
    key: "customer",
    header: "العميل",
    cell: (r) => (
      <>
        <Link href={`/customers/${s(r.customer_id)}`} className="text-heading hover:underline">
          {s(r.customer)}
        </Link>
        <div className="num text-start text-[12.5px] text-muted">{s(r.customer_number)}</div>
      </>
    ),
  },
  { key: "type", header: "النوع", cell: (r) => s(r.type) },
  { key: "company", header: "الشركة", cell: (r) => s(r.company) },
  { key: "plate", header: "اللوحة", cell: (r) => (r.plate ? <bdi dir="ltr" className="num">{s(r.plate)}</bdi> : <span className="text-muted">—</span>) },
  { key: "expires_on", header: "الانتهاء", cell: (r) => <DateText value={s(r.expires_on)} /> },
  { key: "premium", header: "القسط", align: "end", cell: (r) => <MoneyText value={{ amount: s(r.premium), currency: s(r.currency) as Money["currency"] }} /> },
  {
    key: "state",
    header: "الحالة",
    cell: (r) => {
      const st = POLICY_STATE[s(r.state) as PolicyState];
      return st ? <StatusTag tone={st.tone}>{st.label}</StatusTag> : s(r.state);
    },
  },
  { key: "responsible", header: "المسؤول", cell: (r) => s(r.responsible) || <span className="text-muted">—</span> },
];

const paymentColumns: Column<Row>[] = [
  {
    key: "number",
    header: "الدفعة",
    cell: (r) => (
      <Link href={`/finance/payments/${s(r.id)}`} className="num font-medium text-heading hover:underline">
        {s(r.number)}
      </Link>
    ),
  },
  { key: "paid_at", header: "الوقت", cell: (r) => <DateText value={s(r.paid_at)} style="datetime" /> },
  {
    key: "customer",
    header: "العميل",
    cell: (r) => (
      <Link href={`/customers/${s(r.customer_id)}`} className="text-heading hover:underline">
        {s(r.customer)}
      </Link>
    ),
  },
  {
    key: "amount",
    header: "المبلغ",
    align: "end",
    cell: (r) => (
      <>
        <MoneyText value={{ amount: s(r.amount), currency: s(r.currency) as Money["currency"] }} />
        {Boolean(r.reversed) && (
          <div>
            <StatusTag tone="danger">مصحّحة</StatusTag>
          </div>
        )}
      </>
    ),
  },
  { key: "method", header: "الطريقة", cell: (r) => METHOD[s(r.method)] ?? s(r.method) },
  {
    key: "paper",
    header: "المرجع الورقي",
    cell: (r) =>
      r.ledger_number ? (
        <span className="num">
          دفتر {s(r.ledger_number)} · ص {s(r.ledger_page)}
          {r.receipt_no ? ` · سند ${s(r.receipt_no)}` : ""}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  { key: "received_by", header: "استلمها", cell: (r) => s(r.received_by) || <span className="text-muted">—</span> },
];

export function AdvancedSearchView({
  tab,
  values,
  data,
  totals,
  searched,
  lookups,
  canPayments,
  query,
}: {
  tab: "policies" | "payments";
  values: Record<string, string>;
  data: Page<Row>;
  totals: Record<string, string>;
  searched: boolean;
  lookups: { types: Option[]; companies: Option[]; staff: Option[]; sources: Option[] };
  canPayments: boolean;
  query: Query;
}) {
  const v = (k: string) => values[k] ?? "";
  const staff = lookups.staff.map((x) => ({ value: x.id, label: x.name }));

  return (
    <>
      <PageHeader title="البحث المتقدم" eyebrow="أكثر من معيار مع بعض" />
      {canPayments && (
        <FilterChips
          label="شو بتدوّري"
          param="tab"
          pathname={PATH}
          query={{}}
          value={tab}
          options={[
            { value: "policies", label: "البوالص والعملاء" },
            { value: "payments", label: "الدفعات" },
          ]}
        />
      )}

      <Card>
        <Form action={PATH} className="flex flex-col gap-4">
          {tab === "payments" && <input type="hidden" name="tab" value="payments" />}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(190px,100%),1fr))] gap-3">
            {tab === "policies" ? (
              <>
                <TextField label="اسم العميل" name="name" defaultValue={v("name")} />
                <TextField label="الموبايل" name="phone" defaultValue={v("phone")} inputMode="tel" dir="ltr" />
                <TextField label="رقم العميل" name="customer_number" defaultValue={v("customer_number")} dir="ltr" placeholder="C-00012" />
                <TextField label="رقم البوليصة" name="policy_number" defaultValue={v("policy_number")} dir="ltr" />
                <TextField label="رقم اللوحة" name="plate" defaultValue={v("plate")} dir="ltr" />
                <SelectField label="نوع التأمين" name="type" defaultValue={v("type")} placeholder="الكل" options={lookups.types.map((t) => ({ value: t.id, label: t.name }))} />
                <SelectField label="الشركة" name="company" defaultValue={v("company")} placeholder="الكل" options={lookups.companies.map((c) => ({ value: c.id, label: c.name }))} />
                <SelectField label="الحالة" name="state" defaultValue={v("state") || "all"} options={STATES} />
                <DateField label="البداية من" name="starts_from" defaultValue={v("starts_from")} />
                <DateField label="البداية لحد" name="starts_to" defaultValue={v("starts_to")} />
                <DateField label="الانتهاء من" name="expires_from" defaultValue={v("expires_from")} />
                <DateField label="الانتهاء لحد" name="expires_to" defaultValue={v("expires_to")} />
                <TextField label="القسط من" name="premium_min" defaultValue={v("premium_min")} inputMode="decimal" />
                <TextField label="القسط لحد" name="premium_max" defaultValue={v("premium_max")} inputMode="decimal" />
                <SelectField label="الموظف المسؤول" name="staff" defaultValue={v("staff")} placeholder="الكل" options={staff} />
                <SelectField label="مصدر العميل" name="source" defaultValue={v("source")} placeholder="الكل" options={lookups.sources.map((x) => ({ value: x.id, label: x.name }))} />
              </>
            ) : (
              <>
                <TextField label="رقم الدفعة" name="number" defaultValue={v("number")} dir="ltr" placeholder="P-00012" />
                <TextField label="رقم السند" name="receipt" defaultValue={v("receipt")} inputMode="numeric" />
                <TextField label="اسم العميل" name="customer" defaultValue={v("customer")} />
                <TextField label="المبلغ من" name="amount_min" defaultValue={v("amount_min")} inputMode="decimal" />
                <TextField label="المبلغ لحد" name="amount_max" defaultValue={v("amount_max")} inputMode="decimal" />
                <DateField label="من تاريخ" name="from" defaultValue={v("from")} />
                <DateField label="لحد تاريخ" name="to" defaultValue={v("to")} />
                <SelectField
                  label="الطريقة"
                  name="method"
                  defaultValue={v("method")}
                  placeholder="الكل"
                  options={Object.entries(METHOD).map(([value, label]) => ({ value, label }))}
                />
                <SelectField label="استلمها" name="staff" defaultValue={v("staff")} placeholder="الكل" options={staff} />
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonClass("primary", "sm")}>
              بحث
            </button>
            <Link href={tab === "payments" ? `${PATH}?tab=payments` : PATH} className={buttonClass("secondary", "sm")}>
              مسح
            </Link>
          </div>
        </Form>
      </Card>

      {searched && (
        <Card padded={false}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-[22px] pt-[18px] pb-3">
            <h2 className="font-semibold text-heading">
              <span className="num">{formatCount(data.total)}</span> نتيجة
            </h2>
            {Object.entries(totals).map(([cur, amount]) => (
              <span key={cur} className="text-muted">
                المجموع (بدون المصحّحة): <MoneyText value={{ amount, currency: cur as Money["currency"] }} />
              </span>
            ))}
          </div>
          <DataTable
            caption="نتائج البحث"
            columns={tab === "policies" ? policyColumns : paymentColumns}
            data={data}
            rowKey={(r) => s(r.id)}
            pathname={PATH}
            query={query}
            empty={<EmptyState icon={SearchX} title="ما في نتائج بهالمعايير" text="جرّبي معايير أقل." />}
          />
        </Card>
      )}
    </>
  );
}
