import { Suspense } from "react";
import type { Metadata } from "next";
import { ExpiringView } from "@/components/staff/expiring/ExpiringView";
import { EXPIRING_FILTERS, EXPIRING_WINDOWS, getExpiring, getExpiringStats } from "@/lib/queries/expiring";
import { requirePermission } from "@/lib/queries/session";
import type { ExpiringFilter } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "قرّبت تنتهي · مكتب الوفاء" };

export default function Page({ searchParams }: PageProps<"/expiring">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Expiring searchParams={searchParams} />
    </Suspense>
  );
}

async function Expiring({ searchParams }: Pick<PageProps<"/expiring">, "searchParams">) {
  await requirePermission("policies");
  const query = await searchParams;
  const param = one(query.filter);
  const filter: ExpiringFilter = EXPIRING_FILTERS.includes(param as ExpiringFilter) ? (param as ExpiringFilter) : "soon";
  const daysParam = Number(one(query.days));
  const days = (EXPIRING_WINDOWS as readonly number[]).includes(daysParam) ? daysParam : 30;
  const page = Number(one(query.page)) || 1;

  const [data, stats] = await Promise.all([getExpiring({ filter, days, page }), getExpiringStats(days)]);
  return <ExpiringView data={data} stats={stats} filter={filter} days={days} query={query} />;
}
