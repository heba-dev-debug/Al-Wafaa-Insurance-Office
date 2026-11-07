import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocumentsPanel } from "@/components/staff/archive/DocumentsPanel";
import { LicenseView } from "@/components/staff/licenses/LicenseView";
import { getDocuments } from "@/lib/queries/archive";
import { getLicense } from "@/lib/queries/licenses";
import { requirePermission } from "@/lib/queries/session";
import type { LicenseKind } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "الرخصة · مكتب الوفاء" };

export default function Page({ params, searchParams }: PageProps<"/licenses/[kind]/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <License params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function License({ params, searchParams }: Pick<PageProps<"/licenses/[kind]/[id]">, "params" | "searchParams">) {
  const viewer = await requirePermission("licenses");
  const { kind, id } = await params;
  if (kind !== "vehicle" && kind !== "personal") notFound();
  const license = await getLicense(kind as LicenseKind, id);
  if (!license) notFound();
  const query = await searchParams;
  const link = { kind: license.kind === "vehicle" ? "vehicle_license" : "personal_license", id: license.id } as const;
  const documents = await getDocuments(link);
  const canWrite = viewer.role !== "followup";

  return (
    <LicenseView
      license={license}
      canWrite={canWrite}
      canReveal={viewer.permissions.includes("sensitive")}
      renewing={one(query.renew) === "1"}
      documents={<DocumentsPanel link={link} documents={documents} canUpload={canWrite} canArchive={canWrite} />}
    />
  );
}
