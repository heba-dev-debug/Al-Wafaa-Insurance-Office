import Link from "next/link";
import Form from "next/form";
import { BookOpen, ImageIcon, Search } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card, CardHeader } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { inputClass } from "@/components/Field";
import { MoneyText } from "@/components/MoneyText";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag } from "@/components/StatusTag";
import { DocumentsPanel } from "@/components/staff/archive/DocumentsPanel";
import { NewLedgerForm } from "@/components/staff/archive/NewLedgerForm";
import { formatCount } from "@/lib/format";
import type { DocumentItem, Ledger, LedgerKind, Page, PaperRefKind, PaperRefRow } from "@/lib/queries/types";
import type { Query } from "@/lib/url";

// The archive (5.6, D-29): find a line in the paper ledgers by ledger, page, receipt or
// customer, and open the record it points at; one page shows its photo and files (5.7).

const PATH = "/archive";

export const LEDGER_KIND: Record<LedgerKind, string> = { receipts: "سندات قبض", policies: "بوالص", other: "غيره" };

const KIND: Record<PaperRefKind, string> = {
  payment: "دفعة",
  receivable: "ذمة",
  customer: "عميل",
  policy: "بوليصة",
  vehicle_license: "رخصة مركبة",
  personal_license: "رخصة شخصية",
};

export function ledgerName(l: { number: number; kind: LedgerKind; label: string | null }) {
  return `دفتر ${l.number} · ${l.label || LEDGER_KIND[l.kind]}`;
}

function recordHref(r: PaperRefRow): string | null {
  switch (r.kind) {
    case "payment":
      return `/finance/payments/${r.recordId}`;
    case "receivable":
      return r.recordRef ? `/finance?q=${encodeURIComponent(r.recordRef)}&filter=all` : null;
    case "customer":
      return `/customers/${r.recordId}`;
    case "policy":
      return `/policies/${r.recordId}`;
    default:
      return "/licenses";
  }
}

function columns(onePage: boolean): Column<PaperRefRow>[] {
  return [
    ...(onePage
      ? []
      : [
          {
            key: "where",
            header: "الدفتر والصفحة",
            cell: (r: PaperRefRow) => (
              <Link href={`${PATH}?ledger=${r.ledger.id}&pg=${r.page}`} className="whitespace-nowrap hover:underline">
                دفتر <span className="num">{r.ledger.number}</span> · ص <span className="num">{r.page}</span>
              </Link>
            ),
          },
        ]),
    { key: "line", header: "السطر", cell: (r) => <span className="num">{r.line ?? "—"}</span> },
    { key: "receipt", header: "السند", cell: (r) => <span className="num font-semibold">{r.receiptNo ?? "—"}</span> },
    { key: "date", header: "التاريخ", cell: (r) => <DateText value={r.entryDate} /> },
    {
      key: "kind",
      header: "النوع",
      cell: (r) => (
        <>
          {KIND[r.kind]}
          {r.reversed && (
            <span className="ms-1.5">
              <StatusTag tone="danger">مصحّحة</StatusTag>
            </span>
          )}
        </>
      ),
    },
    {
      key: "customer",
      header: "العميل",
      cell: (r) =>
        r.customer ? (
          <Link href={`/customers/${r.customer.id}`} className="font-medium text-heading hover:underline">
            {r.customer.name}
          </Link>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    { key: "amount", header: "المبلغ", cell: (r) => <MoneyText value={r.amount} className="font-normal" /> },
    {
      key: "record",
      header: "السجل الإلكتروني",
      cell: (r) => {
        const href = recordHref(r);
        const label = r.recordRef ?? KIND[r.kind];
        return href ? (
          <Link href={href} className="num font-medium text-info hover:underline">
            {label}
          </Link>
        ) : (
          <span className="num">{label}</span>
        );
      },
    },
  ];
}

function SearchForm({
  ledgers,
  filters,
}: {
  ledgers: Ledger[];
  filters: { ledgerId: string; ledgerPage?: number; receiptNo: string; customer: string };
}) {
  return (
    <Card>
      <Form action={PATH} role="search" className="grid items-end gap-4 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium text-heading">الدفتر</span>
          <select name="ledger" defaultValue={filters.ledgerId} className={`${inputClass} pe-3`}>
            <option value="">كل الدفاتر</option>
            {ledgers.map((l) => (
              <option key={l.id} value={l.id}>
                {ledgerName(l)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium text-heading">الصفحة</span>
          <input name="pg" inputMode="numeric" defaultValue={filters.ledgerPage ?? ""} className={`${inputClass} num`} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium text-heading">رقم السند</span>
          <input name="receipt" inputMode="numeric" placeholder="مثلًا 4418" defaultValue={filters.receiptNo} className={`${inputClass} num`} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium text-heading">اسم العميل أو رقمه</span>
          <input name="customer" placeholder="اختياري" defaultValue={filters.customer} className={inputClass} />
        </label>
        <button type="submit" className={buttonClass("primary")}>
          <Search className="size-4" aria-hidden="true" />
          بحث
        </button>
      </Form>
    </Card>
  );
}

function LedgersCard({ ledgers }: { ledgers: Ledger[] }) {
  return (
    <Card padded={false}>
      <CardHeader
        title={
          <>
            الدفاتر <span className="num text-base font-normal text-muted">({formatCount(ledgers.length)})</span>
          </>
        }
      />
      {ledgers.length === 0 ? (
        <EmptyState icon={BookOpen} title="ما في دفاتر لسا" text="أضيفي الدفتر الورقي اللي بتكتبوا فيه، برقمه زي ما هو على الغلاف." />
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {ledgers.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-[22px] py-3">
              <Link href={`${PATH}?ledger=${l.id}`} className="font-medium text-heading hover:underline">
                {ledgerName(l)}
              </Link>
              <span className="text-sm text-muted">
                <span className="num">{formatCount(l.refs)}</span> قيد
                {l.lastPage !== null && (
                  <>
                    {" · "}آخر صفحة <span className="num">{l.lastPage}</span>
                  </>
                )}
                {l.startedOn && (
                  <>
                    {" · "}من <DateText value={l.startedOn} />
                  </>
                )}
                {l.endedOn && (
                  <>
                    {" "}لـ <DateText value={l.endedOn} />
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ArchiveView({
  ledgers,
  results,
  query,
  filters,
  canAdd,
  canArchive,
  page,
}: {
  ledgers: Ledger[];
  results: Page<PaperRefRow> | null;
  query: Query;
  filters: { ledgerId: string; ledgerPage?: number; receiptNo: string; customer: string };
  canAdd: boolean;
  canArchive: boolean;
  /** One ledger page: the reference its photo hangs on, its files, and a link to show the photo. */
  page: { refId: string; photos: DocumentItem[]; photoUrl: string | null } | null;
}) {
  const ledger = ledgers.find((l) => l.id === filters.ledgerId);
  const onePage = Boolean(ledger && filters.ledgerPage);
  const title = onePage ? (
    <>
      دفتر <span className="num">{ledger!.number}</span> · صفحة <span className="num">{filters.ledgerPage}</span>
    </>
  ) : ledger ? (
    ledgerName(ledger)
  ) : (
    "نتائج البحث"
  );

  return (
    <>
      <PageHeader title="الأرشيف والدفاتر" eyebrow="ربط الإلكتروني بالورقي" actions={canAdd && <NewLedgerForm />} />

      <SearchForm ledgers={ledgers} filters={filters} />

      {results && (
        <div className={onePage ? "grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]" : ""}>
          <Card padded={false}>
            <CardHeader title={title}>
              <StatusTag tone="info">
                <span className="num">{formatCount(results.total)}</span> قيد
              </StatusTag>
            </CardHeader>
            <DataTable
              caption="القيود بالدفتر"
              columns={columns(onePage)}
              data={results}
              rowKey={(r) => r.id}
              pathname={PATH}
              query={query}
              empty={<EmptyState icon={Search} title="ما لقينا ولا قيد" text="جرّبي رقم صفحة أو سند ثاني، أو شيلي فلتر." />}
            />
          </Card>
          {onePage && (
            <Card>
              <h2 className="mb-3 text-lg font-semibold text-heading">صورة الصفحة</h2>
              {page?.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- a 5-minute signed link from the private bucket
                <img
                  src={page.photoUrl}
                  alt={`صورة صفحة ${filters.ledgerPage} من دفتر ${ledger!.number}`}
                  className="w-full rounded-[12px] border border-line object-contain"
                />
              ) : (
                <div className="flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-line bg-table-head text-center text-muted">
                  <ImageIcon className="size-8" strokeWidth={1.5} aria-hidden="true" />
                  ما في صورة لهالصفحة لسا.
                </div>
              )}
              <p className="mt-2.5 mb-5 text-sm text-muted">الصورة بتظهر بس للمخوّلين.</p>
              {page ? (
                <DocumentsPanel
                  link={{ kind: "paper_ref", id: page.refId }}
                  documents={page.photos}
                  title="ملفات الصفحة"
                  canUpload={canAdd}
                  canArchive={canArchive}
                />
              ) : (
                <p className="text-sm text-muted">بتقدري ترفعي صورة الصفحة لما يكون عليها قيد واحد على الأقل.</p>
              )}
            </Card>
          )}
        </div>
      )}

      <LedgersCard ledgers={ledgers} />
    </>
  );
}
