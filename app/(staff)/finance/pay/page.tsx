import { Suspense } from "react";
import Link from "next/link";
import Form from "next/form";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Search, Users } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { inputClass } from "@/components/Field";
import { PageHeader } from "@/components/PageHeader";
import { PaymentForm } from "@/components/staff/finance/PaymentForm";
import { getCustomers } from "@/lib/queries/customers";
import { getOpenReceivables, getPaymentCustomer, getReceiptLedgers } from "@/lib/queries/finance";
import { requirePermission } from "@/lib/queries/session";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "تسجيل دفعة · مكتب الوفاء" };

const eyebrow = (
  <>
    <Link href="/finance" className="hover:underline">
      الذمم والدفعات
    </Link>{" "}
    / دفعة جديدة
  </>
);

export default function Page({ searchParams }: PageProps<"/finance/pay">) {
  return (
    <>
      <PageHeader title="تسجيل دفعة" eyebrow={eyebrow} />
      <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
        <Pay searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Pay({ searchParams }: Pick<PageProps<"/finance/pay">, "searchParams">) {
  const viewer = await requirePermission("finance");
  const query = await searchParams;
  const customerId = one(query.customer);

  if (!customerId) return <PickCustomer q={one(query.q)?.trim().slice(0, 100) ?? ""} />;

  const customer = await getPaymentCustomer(customerId);
  if (!customer) notFound();
  const [receivables, ledgers] = await Promise.all([getOpenReceivables(customer.id), getReceiptLedgers()]);

  return (
    <PaymentForm
      customer={customer}
      receivables={receivables}
      ledgers={ledgers}
      initialReceivableId={one(query.receivable) ?? null}
      receiverName={viewer.name}
    />
  );
}

// Step one: whose payment? The same search as the customers list (name, phone, number, plate).
async function PickCustomer({ q }: { q: string }) {
  const results = q ? await getCustomers({ q, page: 1 }) : null;
  return (
    <Card>
      <Form action="/finance/pay" className="flex flex-wrap gap-2" role="search">
        <label className="relative min-w-0 flex-[1_1_280px]">
          <span className="sr-only">دوّري على العميل</span>
          <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-5 text-muted" aria-hidden="true" />
          <input
            type="search"
            autoComplete="off"
            name="q"
            defaultValue={q}
            autoFocus
            placeholder="مين دفع؟ الاسم، الهاتف، رقم العميل، أو رقم اللوحة"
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
              <Link href={`/finance/pay?customer=${c.id}`} className={buttonClass("secondary", "sm")}>
                دفعة لهالعميل
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!results && <EmptyState icon={Users} title="مين دفع؟" text="دوّري على العميل أول، وبعدين بتطلع ذممه المفتوحة." />}
    </Card>
  );
}
