import { Suspense } from "react";
import type { Metadata } from "next";
import { MessagesView } from "@/components/staff/messages/MessagesView";
import { MESSAGE_FILTERS, getMessageExample, getMessageStats, getMessages } from "@/lib/queries/messages";
import { requirePermission } from "@/lib/queries/session";
import type { MessageFilter } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "التنبيهات والرسائل · مكتب الوفاء" };

export default function Page({ searchParams }: PageProps<"/messages">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Messages searchParams={searchParams} />
    </Suspense>
  );
}

async function Messages({ searchParams }: Pick<PageProps<"/messages">, "searchParams">) {
  await requirePermission("followup");
  const query = await searchParams;
  const param = one(query.filter);
  const filter: MessageFilter = MESSAGE_FILTERS.includes(param as MessageFilter) ? (param as MessageFilter) : "all";
  const q = one(query.q)?.trim().slice(0, 100) ?? "";
  const page = Number(one(query.page)) || 1;

  const [data, stats, example] = await Promise.all([getMessages({ filter, q, page }), getMessageStats(), getMessageExample()]);
  return <MessagesView data={data} stats={stats} example={example} filter={filter} q={q} query={query} />;
}
