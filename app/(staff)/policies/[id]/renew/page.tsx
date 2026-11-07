import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Note } from "@/components/Note";
import { PageHeader } from "@/components/PageHeader";
import { PolicyForm } from "@/components/staff/policies/PolicyForm";
import { getPolicy, getPolicyFormData } from "@/lib/queries/policies";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "تجديد بوليصة · مكتب الوفاء" };

export default function Page({ params }: PageProps<"/policies/[id]/renew">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Renew params={params} />
    </Suspense>
  );
}

// The renewal form (4.8, D-19): filled from the old policy, with the new dates left empty. Saving
// makes a new policy pointing back at the old one, with its own receivable.
async function Renew({ params }: Pick<PageProps<"/policies/[id]/renew">, "params">) {
  const viewer = await requirePermission("policies");
  if (viewer.role === "followup") redirect("/no-access?need=policies");
  const { id } = await params;
  const old = await getPolicy(id);
  if (!old) notFound();
  const data = await getPolicyFormData(old.customer.id);
  if (!data) notFound();

  const header = (
    <PageHeader
      title="تجديد بوليصة"
      eyebrow={
        <>
          <Link href="/policies" className="hover:underline">
            البوالص
          </Link>{" "}
          /{" "}
          <Link href={`/policies/${old.id}`} className="num hover:underline">
            {old.number}
          </Link>{" "}
          / تجديد
        </>
      }
    />
  );

  if (old.status !== "active" && old.status !== "awaiting_renewal") {
    return (
      <>
        {header}
        <Note tone="danger">
          {old.status === "renewed" ? "هاي البوليصة انجددت قبل هيك." : "البوليصة الملغاة أو المسودة ما بتتجدد."}{" "}
          <Link href={`/policies/${old.id}`} className="underline">
            رجوع للبوليصة
          </Link>
        </Note>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="flex flex-col gap-4">
        <Note tone="info">
          تجديد <span className="num">{old.number}</span> لـ{" "}
          <Link href={`/customers/${old.customer.id}`} className="underline">
            {old.customer.name}
          </Link>
          . البيانات من القديمة، والتواريخ الجديدة فاضية. بعد الحفظ، القديمة بتصير «مجددة».
        </Note>
        <PolicyForm data={data} renewFrom={old} />
      </div>
    </>
  );
}
