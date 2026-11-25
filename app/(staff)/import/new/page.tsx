import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { PageHeader } from "@/components/PageHeader";
import { ImportWizard } from "@/components/staff/import/ImportWizard";
import { TZ } from "@/lib/format";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "استيراد جديد · مكتب الوفاء" };

export default function Page() {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <NewImport />
    </Suspense>
  );
}

/** Yesterday in Palestine: the latest a balance date can be (a payment never lands on today's cashbox). */
function yesterdayHebron() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() - 86_400_000));
}

async function NewImport() {
  const viewer = await requirePermission("import");
  await connection();
  const yesterday = yesterdayHebron();
  return (
    <>
      <PageHeader
        title="استيراد من Excel"
        eyebrow={
          <Link href="/import" className="hover:underline">
            الاستيراد
          </Link>
        }
      />
      <ImportWizard yesterday={yesterday} isOwner={viewer.role === "owner"} />
    </>
  );
}
