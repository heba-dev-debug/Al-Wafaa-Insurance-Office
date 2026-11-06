import { Suspense } from "react";
import type { Metadata } from "next";
import { PoliciesView } from "@/components/staff/policies/PoliciesView";
import { POLICY_SORTS, POLICY_STATES, getPolicies, getPolicyLookups, getPolicyStateCounts } from "@/lib/queries/policies";
import { requirePermission } from "@/lib/queries/session";
import type { PolicySort, PolicyStateFilter } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "البوالص · مكتب الوفاء" };

export default function Page({ searchParams }: PageProps<"/policies">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Policies searchParams={searchParams} />
    </Suspense>
  );
}

async function Policies({ searchParams }: Pick<PageProps<"/policies">, "searchParams">) {
  const viewer = await requirePermission("policies");
  const query = await searchParams;

  // Anything unexpected in the URL falls back to the default instead of an error.
  const q = one(query.q)?.trim().slice(0, 100) ?? "";
  const stateParam = one(query.state);
  const state: PolicyStateFilter = POLICY_STATES.includes(stateParam as PolicyStateFilter) ? (stateParam as PolicyStateFilter) : "active";
  const sortParam = one(query.sort);
  const sort: PolicySort = POLICY_SORTS.includes(sortParam as PolicySort) ? (sortParam as PolicySort) : "expires";
  const dir = one(query.dir) === "desc" ? "desc" : "asc";
  const typeId = one(query.type) ?? "";
  const companyId = one(query.company) ?? "";
  const expiresBefore = one(query.before) ?? "";
  const page = Number(one(query.page)) || 1;

  const [data, counts, lookups] = await Promise.all([
    getPolicies({ q, state, typeId, companyId, expiresBefore, sort, dir, page }),
    getPolicyStateCounts(),
    getPolicyLookups(),
  ]);

  return (
    <PoliciesView
      data={data}
      counts={counts}
      lookups={lookups}
      query={query}
      q={q}
      state={state}
      typeId={typeId}
      companyId={companyId}
      expiresBefore={expiresBefore}
      sort={sort}
      dir={dir}
      showMoney={viewer.permissions.includes("finance")}
      canAdd={viewer.role !== "followup"}
    />
  );
}
