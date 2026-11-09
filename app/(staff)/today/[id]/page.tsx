import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { CallResultView } from "@/components/staff/today/CallResultView";
import { getFollowUp } from "@/lib/queries/followup";
import { requirePermission } from "@/lib/queries/session";

export const metadata: Metadata = { title: "نتيجة الاتصال · مكتب الوفاء" };

export default function Page({ params }: PageProps<"/today/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <CallResult params={params} />
    </Suspense>
  );
}

const todayHebron = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hebron", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

async function CallResult({ params }: Pick<PageProps<"/today/[id]">, "params">) {
  await requirePermission("followup");
  const { id } = await params;
  const followUp = await getFollowUp(id);
  if (!followUp) notFound();
  return (
    <>
      <PageHeader
        title="تسجيل نتيجة الاتصال"
        eyebrow={
          <>
            <Link href="/today" className="hover:underline">
              شغل اليوم
            </Link>{" "}
            / {followUp.customer.name}
          </>
        }
      />
      <CallResultView followUp={followUp} today={todayHebron()} />
    </>
  );
}
