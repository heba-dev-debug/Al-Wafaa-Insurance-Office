import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CustomerFileView } from "@/components/staff/customers/CustomerFileView";
import { getCustomerFile, getPortalLink } from "@/lib/queries/customers";
import { getStatementTotals } from "@/lib/queries/finance";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "ملف العميل · مكتب الوفاء" };

export default function Page({ params }: PageProps<"/customers/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 rounded-[20px] bg-ink" aria-busy="true" />}>
      <File params={params} />
    </Suspense>
  );
}

async function File({ params }: Pick<PageProps<"/customers/[id]">, "params">) {
  const viewer = await requirePermission("customers");
  const { id } = await params;
  const customer = await getCustomerFile(id);
  if (!customer) notFound();
  // The balance only for staff who see money (D-24): the others don't get the cards at all.
  const [totals, portalLink] = await Promise.all([
    viewer.permissions.includes("finance") ? getStatementTotals(id) : null,
    getPortalLink(id),
  ]);
  return <CustomerFileView customer={customer} totals={totals} portalLink={portalLink} viewer={viewer} />;
}
