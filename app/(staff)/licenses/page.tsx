import { Suspense } from "react";
import type { Metadata } from "next";
import { LicensesView } from "@/components/staff/licenses/LicensesView";
import { LICENSE_STATES, getLicenseStats, getLicenses } from "@/lib/queries/licenses";
import { requirePermission } from "@/lib/queries/session";
import type { LicenseKind, LicenseStateFilter } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "الرخص · مكتب الوفاء" };

export default function Page({ searchParams }: PageProps<"/licenses">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Licenses searchParams={searchParams} />
    </Suspense>
  );
}

async function Licenses({ searchParams }: Pick<PageProps<"/licenses">, "searchParams">) {
  const viewer = await requirePermission("licenses");
  const query = await searchParams;
  // Anything unexpected in the URL falls back to the default instead of an error.
  const kind: LicenseKind = one(query.kind) === "personal" ? "personal" : "vehicle";
  const q = one(query.q)?.trim().slice(0, 100) ?? "";
  const stateParam = one(query.state);
  const state: LicenseStateFilter = LICENSE_STATES.includes(stateParam as LicenseStateFilter) ? (stateParam as LicenseStateFilter) : "all";
  const page = Number(one(query.page)) || 1;

  const [data, stats] = await Promise.all([getLicenses({ kind, q, state, page }), getLicenseStats(kind)]);

  return <LicensesView kind={kind} data={data} stats={stats} query={query} q={q} state={state} canAdd={viewer.role !== "followup"} />;
}
