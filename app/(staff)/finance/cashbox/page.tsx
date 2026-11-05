import { Suspense } from "react";
import type { Metadata } from "next";
import { CashboxView } from "@/components/staff/finance/CashboxView";
import { getCashbox } from "@/lib/queries/finance";
import { requirePermission } from "@/lib/queries/session";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "صندوق اليوم · مكتب الوفاء" };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function Page({ searchParams }: PageProps<"/finance/cashbox">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Cashbox searchParams={searchParams} />
    </Suspense>
  );
}

async function Cashbox({ searchParams }: Pick<PageProps<"/finance/cashbox">, "searchParams">) {
  await requirePermission("finance");
  const query = await searchParams;
  // Anything unexpected in the URL falls back to today and yourself (or everyone, for the manager).
  const date = DATE.test(one(query.date) ?? "") ? one(query.date)! : undefined;
  const staffId = UUID.test(one(query.staff) ?? "") ? one(query.staff)! : undefined;

  // A day that hasn't come, or someone else's cashbox without being the manager: today's own instead.
  const cashbox = await getCashbox({ date, staffId }).catch(() => getCashbox());
  return <CashboxView cashbox={cashbox} />;
}
