import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocumentsPanel } from "@/components/staff/archive/DocumentsPanel";
import { PolicyView } from "@/components/staff/policies/PolicyView";
import { getDocuments } from "@/lib/queries/archive";
import { getPolicy } from "@/lib/queries/policies";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "البوليصة · مكتب الوفاء" };

export default function Page({ params }: PageProps<"/policies/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Policy params={params} />
    </Suspense>
  );
}

async function Policy({ params }: Pick<PageProps<"/policies/[id]">, "params">) {
  const viewer = await requirePermission("policies");
  const { id } = await params;
  const policy = await getPolicy(id);
  if (!policy) notFound();
  const documents = await getDocuments({ kind: "policy", id: policy.id });
  const canWrite = viewer.role !== "followup";

  return (
    <PolicyView
      policy={policy}
      canWrite={canWrite}
      canPay={viewer.permissions.includes("finance")}
      documents={<DocumentsPanel link={{ kind: "policy", id: policy.id }} documents={documents} canUpload={canWrite} canArchive={canWrite} />}
    />
  );
}
