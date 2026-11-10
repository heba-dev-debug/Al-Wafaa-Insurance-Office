import { Suspense } from "react";
import type { Metadata } from "next";
import { ReportsView } from "@/components/staff/reports/ReportsView";
import { requirePermission } from "@/lib/queries/session";
import { REPORTS, REPORT_LINKS } from "@/lib/reports";

export const metadata: Metadata = { title: "التقارير · مكتب الوفاء" };

export default function Page() {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Reports />
    </Suspense>
  );
}

async function Reports() {
  const viewer = await requirePermission("reports");
  const may = (ps: readonly string[]) => ps.every((p) => viewer.permissions.includes(p as (typeof viewer.permissions)[number]));
  return <ReportsView reports={REPORTS.filter((r) => may(r.permissions))} links={REPORT_LINKS.filter((l) => may(l.permissions))} />;
}
