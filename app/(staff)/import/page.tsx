import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { ImportList } from "@/components/staff/import/ImportList";
import { WipeOfficeData } from "@/components/staff/import/WipeOfficeData";
import { getImportJobs, getWipeCounts } from "@/lib/queries/import";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "استيراد من Excel · مكتب الوفاء" };

export default function Page() {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Imports />
    </Suspense>
  );
}

async function Imports() {
  const viewer = await requirePermission("import");
  await connection();
  // The wipe (23/11): import, never followup; the database decides (wipe_counts is null otherwise).
  const [jobs, counts] = await Promise.all([getImportJobs(), viewer.role === "followup" ? null : getWipeCounts()]);
  return (
    <>
      <ImportList jobs={jobs} />
      {counts && <WipeOfficeData counts={counts} />}
    </>
  );
}
