import { Suspense } from "react";
import type { Metadata } from "next";
import { AdvancedSearchView } from "@/components/staff/search/AdvancedSearchView";
import { getReferralSources } from "@/lib/queries/customers";
import { getPolicyLookups } from "@/lib/queries/policies";
import { PAYMENT_CRITERIA, POLICY_CRITERIA, SEARCH_PAGE_SIZE, getStaffOptions, searchPayments, searchPolicies } from "@/lib/queries/search";
import { requirePermission } from "@/lib/queries/session";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "البحث المتقدم · مكتب الوفاء" };

export default function Page({ searchParams }: PageProps<"/search">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Search searchParams={searchParams} />
    </Suspense>
  );
}

async function Search({ searchParams }: Pick<PageProps<"/search">, "searchParams">) {
  const viewer = await requirePermission("policies");
  const query = await searchParams;
  const canPayments = viewer.permissions.includes("finance");
  const tab = canPayments && one(query.tab) === "payments" ? "payments" : "policies";
  const keys = tab === "payments" ? PAYMENT_CRITERIA : POLICY_CRITERIA;
  const values: Record<string, string> = {};
  for (const k of keys) {
    const v = one(query[k])?.trim();
    if (v && !(k === "state" && v === "all")) values[k] = v;
  }
  // Results only once something was asked (an empty form shows nothing, not everything).
  const searched = Object.keys(values).length > 0;
  const page = Number(one(query.page)) || 1;

  const [result, policyLookups, staff, sources] = await Promise.all([
    searched ? (tab === "payments" ? searchPayments(values, page) : searchPolicies(values, page)) : Promise.resolve({ total: 0, rows: [] }),
    getPolicyLookups(),
    getStaffOptions(),
    viewer.permissions.includes("customers") ? getReferralSources() : Promise.resolve([]),
  ]);

  return (
    <AdvancedSearchView
      tab={tab}
      values={values}
      data={{ rows: result.rows, total: result.total, page, pageSize: SEARCH_PAGE_SIZE }}
      totals={"totals" in result && result.totals ? result.totals : {}}
      searched={searched}
      lookups={{ ...policyLookups, staff, sources }}
      canPayments={canPayments}
      query={query}
    />
  );
}
