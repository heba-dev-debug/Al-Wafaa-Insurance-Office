import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { DebtForm } from "@/components/staff/finance/DebtForm";
import { PickCustomer } from "@/components/staff/finance/PickCustomer";
import { getPaymentCustomer } from "@/lib/queries/finance";
import { requirePermission } from "@/lib/queries/session";
import { one } from "@/lib/url";

// «دين على عميل»: from the customer's file (the customer given), or from «جديد» (search first).

export const metadata: Metadata = { title: "إضافة دين · مكتب الوفاء" };

const eyebrow = (
  <>
    <Link href="/finance" className="hover:underline">
      الذمم والدفعات
    </Link>{" "}
    / دين جديد
  </>
);

export default function Page({ searchParams }: PageProps<"/finance/debt">) {
  return (
    <>
      <PageHeader title="إضافة دين على العميل" eyebrow={eyebrow} />
      <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
        <Debt searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Debt({ searchParams }: Pick<PageProps<"/finance/debt">, "searchParams">) {
  await requirePermission("finance");
  const query = await searchParams;
  const customerId = one(query.customer);
  if (!customerId) {
    return (
      <PickCustomer
        q={one(query.q)?.trim().slice(0, 100) ?? ""}
        action="/finance/debt"
        placeholder="على مين الدين؟ الاسم، الهاتف، رقم العميل، أو رقم اللوحة"
        linkLabel="دين على هالعميل"
        emptyTitle="على مين الدين؟"
        emptyText="دوّري على العميل، وبعدين اكتبي المبلغ وعلى شو."
      />
    );
  }
  const customer = await getPaymentCustomer(customerId);
  if (!customer) notFound();
  return <DebtForm customer={customer} />;
}
