import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { PaymentForm } from "@/components/staff/finance/PaymentForm";
import { PickCustomer } from "@/components/staff/finance/PickCustomer";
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

  if (!customerId) {
    return (
      <PickCustomer
        q={one(query.q)?.trim().slice(0, 100) ?? ""}
        action="/finance/pay"
        placeholder="مين دفع؟ الاسم، الهاتف، رقم العميل، أو رقم اللوحة"
        linkLabel="دفعة من هالعميل"
        emptyTitle="مين دفع؟"
        emptyText="دوّري على العميل أول، وبعدين بتطلع ذممه المفتوحة."
      />
    );
  }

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
