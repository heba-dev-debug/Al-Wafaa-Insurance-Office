import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { AuditView } from "@/components/staff/audit/AuditView";
import { AUDIT_CATEGORIES, getAuditLog } from "@/lib/queries/audit";
import { requirePermission } from "@/lib/queries/session";
import type { AuditCategory } from "@/lib/queries/types";
import { TZ } from "@/lib/format";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "سجل التعديلات · مكتب الوفاء" };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default function Page({ searchParams }: PageProps<"/audit">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Audit searchParams={searchParams} />
    </Suspense>
  );
}

/** "2026-11-05", days ago, in Palestine. */
function hebronDay(daysAgo: number) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() - daysAgo * 86_400_000));
}

async function Audit({ searchParams }: Pick<PageProps<"/audit">, "searchParams">) {
  await requirePermission("audit");
  await connection();
  const query = await searchParams;
  const catParam = one(query.category);
  const category: AuditCategory = AUDIT_CATEGORIES.includes(catParam as AuditCategory) ? (catParam as AuditCategory) : "all";
  const q = one(query.q)?.trim().slice(0, 100) ?? "";
  // The log grows fast (every change), so without a search it opens on the last 30 days.
  const from = DATE.test(one(query.from) ?? "") ? one(query.from)! : q ? "" : hebronDay(30);
  const to = DATE.test(one(query.to) ?? "") ? one(query.to)! : "";
  const page = Number(one(query.page)) || 1;

  const data = await getAuditLog({ category, q, from, to, page });
  return <AuditView data={data} query={query} category={category} q={q} from={from} to={to} />;
}
