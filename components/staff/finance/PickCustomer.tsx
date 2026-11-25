import Link from "next/link";
import Form from "next/form";
import { Search, Users } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { inputClass } from "@/components/Field";
import { getCustomers } from "@/lib/queries/customers";

// Step one of «دفعة من عميل» and «دين على عميل»: which customer? The same search as the
// customers list (name, phone, number, plate); each result opens `${action}?customer=id`.

export async function PickCustomer({
  q,
  action,
  placeholder,
  linkLabel,
  emptyTitle,
  emptyText,
}: {
  q: string;
  action: "/finance/pay" | "/finance/debt";
  placeholder: string;
  linkLabel: string;
  emptyTitle: string;
  emptyText: string;
}) {
  const results = q ? await getCustomers({ q, page: 1 }) : null;
  return (
    <Card>
      <Form action={action} className="flex flex-wrap gap-2" role="search">
        <label className="relative min-w-0 flex-[1_1_280px]">
          <span className="sr-only">دوّري على العميل</span>
          <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-5 text-muted" aria-hidden="true" />
          <input
            type="search"
            autoComplete="off"
            name="q"
            defaultValue={q}
            autoFocus
            placeholder={placeholder}
            className={`${inputClass} ps-11`}
          />
        </label>
        <button type="submit" className={buttonClass("primary")}>
          بحث
        </button>
      </Form>

      {results && results.rows.length === 0 && (
        <EmptyState icon={Search} title={`ما في عميل بـ «${q}»`} text="جرّبي الهاتف أو رقم العميل." />
      )}
      {results && results.rows.length > 0 && (
        <ul className="mt-4 divide-y divide-line">
          {results.rows.slice(0, 20).map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{c.name}</div>
                <div className="num text-start text-sm text-muted">
                  {c.number}
                  {c.phone ? ` · ${c.phone}` : ""}
                  {c.area ? ` · ${c.area}` : ""}
                </div>
              </div>
              <Link href={`${action}?customer=${c.id}`} className={buttonClass("secondary", "sm")}>
                {linkLabel}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!results && <EmptyState icon={Users} title={emptyTitle} text={emptyText} />}
    </Card>
  );
}
