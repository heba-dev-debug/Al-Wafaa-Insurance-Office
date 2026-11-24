import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ImportReview } from "@/components/staff/import/ImportReview";
import { TZ } from "@/lib/format";
import { getImportJob, getImportRows } from "@/lib/queries/import";
import { requirePermission } from "@/lib/queries/session";
import type { ImportRowFilter } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "مراجعة الاستيراد · مكتب الوفاء" };

const FILTERS: ImportRowFilter[] = ["decide", "error", "duplicate", "valid", "excluded", "imported", "all"];

export default function Page({ params, searchParams }: PageProps<"/import/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Review params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** Yesterday in Palestine: the latest a balance date can be. */
function yesterdayHebron() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() - 86_400_000));
}

async function Review({ params, searchParams }: Pick<PageProps<"/import/[id]">, "params" | "searchParams">) {
  const viewer = await requirePermission("import");
  await connection();
  const { id } = await params;
  const query = await searchParams;
  const job = await getImportJob(id);
  if (!job) notFound();
  const closed = job.status === "done" || job.status === "failed";
  const asked = one(query.filter) as ImportRowFilter | undefined;
  const filter: ImportRowFilter = asked && FILTERS.includes(asked) ? asked : closed ? "imported" : job.waiting ? "decide" : "all";
  const rows = await getImportRows(id, filter, Number(one(query.page)) || 1);
  return (
    <ImportReview job={job} rows={rows} filter={filter} query={query} isOwner={viewer.role === "owner"} yesterday={yesterdayHebron()} />
  );
}
