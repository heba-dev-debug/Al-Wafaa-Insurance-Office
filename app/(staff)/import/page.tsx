import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { ImportList } from "@/components/staff/import/ImportList";
import { getImportJobs } from "@/lib/queries/import";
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
  await requirePermission("import");
  await connection();
  const jobs = await getImportJobs();
  return <ImportList jobs={jobs} />;
}
