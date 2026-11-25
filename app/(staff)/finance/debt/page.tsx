import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { DebtForm } from "@/components/staff/finance/DebtForm";
import { getPaymentCustomer } from "@/lib/queries/finance";
import { requirePermission } from "@/lib/queries/session";
import { one } from "@/lib/url";

// «إضافة دين» on a customer: opened from their file, so the customer is always given.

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
  const customerId = one((await searchParams).customer);
  if (!customerId) redirect("/customers");
  const customer = await getPaymentCustomer(customerId);
  if (!customer) notFound();
  return <DebtForm customer={customer} />;
}
