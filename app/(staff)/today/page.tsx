import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { TodayView } from "@/components/staff/today/TodayView";
import { getFinanceStats } from "@/lib/queries/finance";
import { FOLLOW_UP_FILTERS, getFollowUpStats, getFollowUps } from "@/lib/queries/followup";
import { requirePermission } from "@/lib/queries/session";
import type { FollowUpFilter } from "@/lib/queries/types";
import { one } from "@/lib/url";

export const metadata: Metadata = { title: "شغل اليوم · مكتب الوفاء" };

export default function Page({ searchParams }: PageProps<"/today">) {
  return (
    <Suspense fallback={<div className="h-96 rounded-card border border-line bg-card" aria-busy="true" />}>
      <Today searchParams={searchParams} />
    </Suspense>
  );
}

// Palestine time for the greeting and the date (D-12).
function now() {
  const date = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Hebron" }).format(date));
  const dateLabel = new Intl.DateTimeFormat("ar-SY-u-nu-latn", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Hebron",
  }).format(date);
  return { hour, dateLabel };
}

async function Today({ searchParams }: Pick<PageProps<"/today">, "searchParams">) {
  await connection();
  const viewer = await requirePermission("followup");
  const query = await searchParams;
  const filterParam = one(query.filter);
  const filter: FollowUpFilter = FOLLOW_UP_FILTERS.includes(filterParam as FollowUpFilter) ? (filterParam as FollowUpFilter) : "all";
  const mine = one(query.mine) === "1";
  const page = Number(one(query.page)) || 1;

  const [data, stats, finance] = await Promise.all([
    getFollowUps({ filter, mine, page }),
    getFollowUpStats(),
    viewer.permissions.includes("finance") ? getFinanceStats() : Promise.resolve(null),
  ]);

  const { hour, dateLabel } = now();
  const firstName = viewer.name.split(" ")[0];
  return (
    <TodayView
      greeting={`${hour < 12 ? "صباح الخير" : "مساء الخير"}، ${firstName}`}
      dateLabel={dateLabel}
      data={data}
      stats={stats}
      // The cards show the shekel line; other currencies stay on the money screens.
      finance={finance ? (finance.find((f) => f.currency === "ILS") ?? finance[0] ?? null) : null}
      filter={filter}
      mine={mine}
      query={query}
    />
  );
}
