import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Note } from "@/components/Note";
import { CustomerFileView } from "@/components/staff/customers/CustomerFileView";
import { getCustomerFile, getPortalLink } from "@/lib/queries/customers";
import { getStatementTotals } from "@/lib/queries/finance";
import { requirePermission } from "@/lib/queries/session";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "ملف العميل · مكتب الوفاء" };

export default function Page({ params, searchParams }: PageProps<"/customers/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 rounded-[20px] bg-ink" aria-busy="true" />}>
      <File params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function File({ params, searchParams }: Pick<PageProps<"/customers/[id]">, "params" | "searchParams">) {
  const viewer = await requirePermission("customers");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const customer = await getCustomerFile(id);
  if (!customer) notFound();
  // The balance only for staff who see money (D-24): the others don't get the cards at all.
  const [totals, portalLink] = await Promise.all([
    viewer.permissions.includes("finance") ? getStatementTotals(id) : null,
    getPortalLink(id),
  ]);
  // Back from «إضافة دين»: say it was added (the number only, as the database gave it).
  const debt = one(query.debt)?.slice(0, 20);
  return (
    <>
      {debt && (
        <div className="mb-4">
          <Note tone="secure" role="status">
            انضاف الدين <span className="num">{debt}</span> على العميل، وصار ضمن المتبقي عليه.
          </Note>
        </div>
      )}
      <CustomerFileView customer={customer} totals={totals} portalLink={portalLink} viewer={viewer} />
    </>
  );
}
