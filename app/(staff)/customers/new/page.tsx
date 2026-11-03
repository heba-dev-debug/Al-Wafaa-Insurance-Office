import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { CustomerForm } from "@/components/staff/customers/CustomerForm";
import { getReferralSources } from "@/lib/queries/customers";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "إضافة عميل · مكتب الوفاء" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="إضافة عميل"
        eyebrow={
          <>
            <Link href="/customers" className="hover:underline">العملاء</Link> / جديد
          </>
        }
      />
      <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
        <NewCustomer />
      </Suspense>
    </>
  );
}

async function NewCustomer() {
  const viewer = await requirePermission("customers");
  if (viewer.role === "followup") redirect("/no-access?need=customers");
  return <CustomerForm sources={await getReferralSources()} />;
}
