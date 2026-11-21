import Link from "next/link";
import Form from "next/form";
import { Plus, Search, Users } from "lucide-react";
import { ButtonLink, buttonClass } from "@/components/Button";
import { Card, CardHeader } from "@/components/Card";
import { DataTable, type Column } from "@/components/DataTable";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { inputClass } from "@/components/Field";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag } from "@/components/StatusTag";
import { formatCount } from "@/lib/format";
import type { CustomerFilter, CustomerRow, CustomerSort, Page } from "@/lib/queries/types";
import type { Query } from "@/lib/url";

// The customers list (4.1): search, filters, sorting and pages all live in the URL (D-35).

const PATH = "/customers";

const FILTERS: { value: CustomerFilter; label: string }[] = [
  { value: "all", label: "الكل" },
  { value: "consent", label: "موافقين على واتساب" },
  { value: "no_consent", label: "بدون موافقة واتساب" },
  { value: "has_vehicle", label: "عندهم مركبات" },
];

const COLUMNS: Column<CustomerRow>[] = [
  {
    key: "name",
    header: "العميل",
    sortKey: "name",
    cell: (c) => (
      <>
        <Link href={`/customers/${c.id}`} className="font-medium text-heading hover:underline">
          {c.name}
        </Link>
        <div className="num text-start text-[12.5px] text-muted">{c.number}</div>
      </>
    ),
  },
  {
    key: "phone",
    header: "الهاتف",
    cell: (c) => (c.phone ? <span className="num">{c.phone}</span> : <span className="text-muted">—</span>),
  },
  { key: "area", header: "المنطقة", cell: (c) => c.area ?? <span className="text-muted">—</span> },
  { key: "referral", header: "مين أحاله", cell: (c) => c.referral ?? <span className="text-muted">—</span> },
  {
    key: "vehicles",
    header: "مركبات",
    cell: (c) => (c.vehicles ? <span className="num">{c.vehicles}</span> : <span className="text-muted">—</span>),
  },
  {
    key: "consent",
    header: "واتساب",
    cell: (c) =>
      c.whatsappConsent ? <StatusTag tone="ok">موافق</StatusTag> : <StatusTag tone="neutral">بدون موافقة</StatusTag>,
  },
  { key: "created", header: "أُضيف", sortKey: "created", cell: (c) => <DateText value={c.createdAt} /> },
];

export function CustomersView({
  data,
  query,
  q,
  filter,
  sort,
  dir,
  canAdd,
}: {
  data: Page<CustomerRow>;
  query: Query;
  q: string;
  filter: CustomerFilter;
  sort: CustomerSort;
  dir: "asc" | "desc";
  canAdd: boolean;
}) {
  return (
    <>
      <PageHeader
        title="العملاء"
        eyebrow={
          <>
            <span className="num">{formatCount(data.total)}</span> {q || filter !== "all" ? "نتيجة" : "عميل"}
          </>
        }
        actions={
          canAdd && (
            <ButtonLink href="/customers/new" variant="primary" icon={<Plus className="size-4" aria-hidden="true" />}>
              إضافة عميل
            </ButtonLink>
          )
        }
      />

      <Card padded={false}>
        <CardHeader title="قائمة العملاء">
          <FilterChips options={FILTERS} value={filter} pathname={PATH} query={query} />
        </CardHeader>

        <Form action={PATH} className="flex flex-wrap gap-2 px-[22px] pb-4" role="search">
          {/* Keep the chosen filter and sort when searching; a new search goes back to page 1. */}
          {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
          {sort !== "number" && <input type="hidden" name="sort" value={sort} />}
          {dir !== "desc" && <input type="hidden" name="dir" value={dir} />}
          <label className="relative min-w-0 flex-[1_1_280px]">
            <span className="sr-only">بحث بالعملاء</span>
            <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-5 text-muted" aria-hidden="true" />
            <input
              type="search"
              autoComplete="off"
              name="q"
              defaultValue={q}
              placeholder="الاسم، الهاتف، رقم العميل، أو رقم اللوحة"
              className={`${inputClass} ps-11`}
            />
          </label>
          <button type="submit" className={buttonClass("secondary")}>
            بحث
          </button>
          {q && (
            <Link href={PATH} className={buttonClass("secondary")}>
              مسح البحث
            </Link>
          )}
        </Form>

        <DataTable
          caption="العملاء"
          columns={COLUMNS}
          data={data}
          rowKey={(c) => c.id}
          pathname={PATH}
          query={query}
          sort={{ key: sort, dir }}
          empty={
            q ? (
              <EmptyState
                icon={Search}
                title={`ما في عميل بـ «${q}»`}
                text="البحث بيشتغل بالاسم (بأي كتابة)، أو الهاتف، أو رقم العميل، أو رقم اللوحة."
              />
            ) : (
              <EmptyState
                icon={Users}
                title="ما في عملاء هون"
                text={filter === "all" ? "أول عميل بينضاف من «إضافة عميل»." : "ما في عملاء بهالفلتر."}
                action={
                  canAdd && filter === "all" ? (
                    <ButtonLink href="/customers/new" variant="primary">
                      إضافة عميل
                    </ButtonLink>
                  ) : undefined
                }
              />
            )
          }
        />
      </Card>
    </>
  );
}
