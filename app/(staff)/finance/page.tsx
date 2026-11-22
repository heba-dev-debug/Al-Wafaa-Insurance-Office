import { Suspense } from "react";
import type { Metadata } from "next";
import { RatesCard } from "@/components/staff/finance/RatesCard";
import { ReceivablesView } from "@/components/staff/finance/ReceivablesView";
import { RECEIVABLE_FILTERS, RECEIVABLE_SORTS, getFinanceStats, getReceivables } from "@/lib/queries/finance";
import { getExchangeRates } from "@/lib/queries/rates";
import { requirePermission } from "@/lib/queries/session";
import type { ReceivableFilter, ReceivableSort } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "الذمم والدفعات · مكتب الوفاء" };

export default function Page({ searchParams }: PageProps<"/finance">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Receivables searchParams={searchParams} />
    </Suspense>
  );
}

async function Receivables({ searchParams }: Pick<PageProps<"/finance">, "searchParams">) {
  await requirePermission("finance");
  const query = await searchParams;

  // Anything unexpected in the URL falls back to the default instead of an error.
  const q = one(query.q)?.trim().slice(0, 100) ?? "";
  const filterParam = one(query.filter);
  const filter: ReceivableFilter = RECEIVABLE_FILTERS.includes(filterParam as ReceivableFilter)
    ? (filterParam as ReceivableFilter)
    : "open";
  const sortParam = one(query.sort);
  const sort: ReceivableSort = RECEIVABLE_SORTS.includes(sortParam as ReceivableSort) ? (sortParam as ReceivableSort) : "due";
  const page = Number(one(query.page)) || 1;

  const [data, stats, rates] = await Promise.all([getReceivables({ q, filter, sort, page }), getFinanceStats(), getExchangeRates()]);

  return (
    <ReceivablesView
      data={data}
      stats={stats}
      query={query}
      q={q}
      filter={filter}
      sort={sort}
      rates={<RatesCard rates={rates} canSet />}
    />
  );
}
