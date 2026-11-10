import { Suspense } from "react";
import type { Metadata } from "next";
import { OverviewView } from "@/components/staff/overview/OverviewView";
import { getAuditLog } from "@/lib/queries/audit";
import { getFinanceStats } from "@/lib/queries/finance";
import { getOverviewStats } from "@/lib/queries/overview";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "لوحة الأرقام · مكتب الوفاء" };

export default function Page() {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const viewer = await requirePermission("reports");
  const can = (p: string) => viewer.permissions.includes(p as (typeof viewer.permissions)[number]);

  const [stats, finance, recent] = await Promise.all([
    getOverviewStats(),
    can("finance") ? getFinanceStats() : Promise.resolve(null),
    // An extra section: if the audit log can't answer now, the rest of the dashboard still shows.
    can("audit")
      ? getAuditLog({ page: 1 })
          .then((p) => p.rows.slice(0, 8))
          .catch(() => "unavailable" as const)
      : Promise.resolve(null),
  ]);

  return (
    <OverviewView
      stats={stats}
      // The shekel line; other currencies stay on the money screens.
      finance={finance ? (finance.find((f) => f.currency === "ILS") ?? finance[0] ?? null) : null}
      recent={recent}
      show={{ customers: can("customers"), policies: can("policies"), licenses: can("licenses"), followup: can("followup") }}
    />
  );
}
