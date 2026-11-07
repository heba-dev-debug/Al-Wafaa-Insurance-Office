import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { CustomerForm } from "@/components/staff/customers/CustomerForm";
import { getCustomerForEdit, getReferralSources } from "@/lib/queries/customers";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "تعديل عميل · مكتب الوفاء" };

export default function Page({ params }: PageProps<"/customers/[id]/edit">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <EditCustomer params={params} />
    </Suspense>
  );
}

async function EditCustomer({ params }: Pick<PageProps<"/customers/[id]/edit">, "params">) {
  const viewer = await requirePermission("customers");
  if (viewer.role === "followup") redirect("/no-access?need=customers");
  const { id } = await params;
  const customer = await getCustomerForEdit(id);
  if (!customer) notFound();
  const sources = await getReferralSources(customer.referralSourceId);
  return (
    <>
      <PageHeader
        title={`تعديل: ${customer.fullName}`}
        eyebrow={
          <>
            <Link href="/customers" className="hover:underline">العملاء</Link> / <span className="num">{customer.number}</span>
          </>
        }
      />
      <CustomerForm customer={customer} sources={sources} />
    </>
  );
}
