import { Suspense } from "react";
import Link from "next/link";
import Form from "next/form";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Search, Users } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { inputClass } from "@/components/Field";
import { PageHeader } from "@/components/PageHeader";
import { LicenseForm } from "@/components/staff/licenses/LicenseForm";
import { getCustomers } from "@/lib/queries/customers";
import { getLicenseFormData } from "@/lib/queries/licenses";
import { requirePermission } from "@/lib/queries/session";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "رخصة جديدة · مكتب الوفاء" };

const eyebrow = (
  <>
    <Link href="/licenses" className="hover:underline">
      الرخص
    </Link>{" "}
    / جديدة
  </>
);

export default function Page({ searchParams }: PageProps<"/licenses/new">) {
  return (
    <>
      <PageHeader title="رخصة جديدة" eyebrow={eyebrow} />
      <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
        <NewLicense searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewLicense({ searchParams }: Pick<PageProps<"/licenses/new">, "searchParams">) {
  const viewer = await requirePermission("licenses");
  if (viewer.role === "followup") redirect("/no-access?need=licenses");
  const query = await searchParams;
  const customerId = one(query.customer);

  if (!customerId) return <PickCustomer q={one(query.q)?.trim().slice(0, 100) ?? ""} />;

  const data = await getLicenseFormData(customerId);
  if (!data) notFound();
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[12.5px] text-muted">الرخصة لـ</div>
            <Link href={`/customers/${data.customer.id}`} className="font-medium text-heading hover:underline">
              {data.customer.name}
            </Link>
            <span className="num ms-2 text-sm text-muted">{data.customer.number}</span>
          </div>
          <Link href="/licenses/new" className={buttonClass("secondary", "sm")}>
            عميل ثاني
          </Link>
        </div>
      </Card>
      <LicenseForm data={data} initialKind={one(query.kind) === "personal" ? "personal" : "vehicle"} />
    </div>
  );
}

// Step one: whose license? The same search as the customers list (name, phone, number, plate).
async function PickCustomer({ q }: { q: string }) {
  const results = q ? await getCustomers({ q, page: 1 }) : null;
  return (
    <Card>
      <Form action="/licenses/new" className="flex flex-wrap gap-2" role="search">
        <label className="relative min-w-0 flex-[1_1_280px]">
          <span className="sr-only">دوّري على العميل</span>
          <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-5 text-muted" aria-hidden="true" />
          <input
            type="search"
            autoComplete="off"
            name="q"
            defaultValue={q}
            autoFocus
            placeholder="لمين الرخصة؟ الاسم، الهاتف، رقم العميل، أو رقم اللوحة"
            className={`${inputClass} ps-11`}
          />
        </label>
        <button type="submit" className={buttonClass("primary")}>
          بحث
        </button>
      </Form>

      {results && results.rows.length === 0 && (
        <EmptyState
          icon={Search}
          title={`ما في عميل بـ «${q}»`}
          text={
            <>
              جرّبي الهاتف أو رقم العميل، أو{" "}
              <Link href="/customers/new" className="underline">
                ضيفي عميل جديد
              </Link>
              .
            </>
          }
        />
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
              <Link href={`/licenses/new?customer=${c.id}`} className={buttonClass("secondary", "sm")}>
                رخصة لهالعميل
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!results && <EmptyState icon={Users} title="لمين الرخصة؟" text="دوّري على العميل أول، وبعدين بتعبّي الرخصة." />}
    </Card>
  );
}
