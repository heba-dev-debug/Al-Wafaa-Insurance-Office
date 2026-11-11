import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { MergeView } from "@/components/staff/customers/MergeView";
import { findCustomerId, getCustomerFile, getMergePreview } from "@/lib/queries/customers";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "دمج عميلين · مكتب الوفاء" };

// 4.4: /customers/[id]/merge?with=C-00012&keep=other. [id] is the file we came from; `with` is
// the other customer by number; `keep` says which stays (this one unless "other").
export default function Page({ params, searchParams }: PageProps<"/customers/[id]/merge">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Merge params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Merge({ params, searchParams }: Pick<PageProps<"/customers/[id]/merge">, "params" | "searchParams">) {
  const viewer = await requirePermission("customers");
  if (viewer.role !== "owner") redirect("/no-access?need=customers");
  const { id } = await params;
  const sp = await searchParams;
  const withNumber = typeof sp.with === "string" ? sp.with.trim() : "";
  const keepOther = sp.keep === "other";

  const current = await getCustomerFile(id);
  if (!current) notFound();
  const otherId = withNumber ? await findCustomerId(withNumber) : null;
  const preview =
    otherId && otherId !== id ? await getMergePreview(keepOther ? otherId : id, keepOther ? id : otherId) : null;

  return (
    <>
      <PageHeader
        title="دمج عميلين مكررين"
        eyebrow={
          <>
            <Link href="/customers" className="hover:underline">العملاء</Link> /{" "}
            <Link href={`/customers/${id}`} className="hover:underline">
              <span className="num">{current.number}</span>
            </Link>
          </>
        }
      />
      <MergeView
        currentId={id}
        currentNumber={current.number}
        withNumber={withNumber}
        notFoundNumber={Boolean(withNumber) && (!otherId || otherId === id)}
        keepOther={keepOther}
        preview={preview}
      />
    </>
  );
}
