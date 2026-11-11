import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ReportView } from "@/components/staff/reports/ReportView";
import { getPolicyLookups } from "@/lib/queries/policies";
import { REPORT_PAGE_SIZE, runReport } from "@/lib/queries/reports";
import { requirePermission } from "@/lib/queries/session";
import { reportByKey } from "@/lib/reports";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "تقرير · مكتب الوفاء" };

export default function Page({ params, searchParams }: PageProps<"/reports/[key]">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Report params={params} searchParams={searchParams} />
    </Suspense>
  );
}

// This month in Palestine time, for the dates the form starts with.
function thisMonth() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hebron", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return { from: `${today.slice(0, 8)}01`, to: today };
}

async function Report({ params, searchParams }: Pick<PageProps<"/reports/[key]">, "params" | "searchParams">) {
  const viewer = await requirePermission("reports");
  const { key } = await params;
  const def = reportByKey(key);
  if (!def) notFound();
  if (!def.permissions.every((p) => viewer.permissions.includes(p))) redirect(`/no-access?need=${def.permissions.join(",")}`);

  const query = await searchParams;
  const month = thisMonth();
  const values = {
    from: one(query.from) ?? month.from,
    to: one(query.to) ?? month.to,
    type: one(query.type) ?? "",
    company: one(query.company) ?? "",
    state: one(query.state) ?? "",
  };
  const page = Number(one(query.page)) || 1;

  const [result, lookups] = await Promise.all([
    runReport(def, { ...values, page }),
    def.filters.includes("type") || def.filters.includes("company") ? getPolicyLookups() : Promise.resolve({ types: [], companies: [] }),
  ]);

  return (
    <ReportView
      def={def}
      data={{ rows: result.rows, total: result.total, page, pageSize: REPORT_PAGE_SIZE }}
      totals={result.totals}
      values={values}
      lookups={lookups}
      query={query}
      canExport={viewer.permissions.includes("export")}
    />
  );
}
