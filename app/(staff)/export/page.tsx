import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card } from "@/components/Card";
import { PageHeader } from "@/components/PageHeader";
import { FullExport } from "@/components/staff/export/FullExport";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "تصدير كل البيانات · مكتب الوفاء" };

// «تصدير كل البيانات» for the manager (7.7): the office's whole data in one file, to keep or move.
export default function Page() {
  return (
    <>
      <PageHeader title="تصدير كل البيانات" eyebrow="نسخة من كل بيانات المكتب بملف Excel وحد" />
      <Suspense fallback={<div className="h-64 rounded-card border border-line bg-card" aria-busy="true" />}>
        <Export />
      </Suspense>
    </>
  );
}

async function Export() {
  const viewer = await requirePermission("export");
  if (viewer.role !== "owner") redirect("/no-access?need=owner");
  return (
    <Card>
      <FullExport />
    </Card>
  );
}
