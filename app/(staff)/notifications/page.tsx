import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { NotificationsList } from "@/components/staff/notifications/NotificationsList";
import { getMyNotifications } from "@/lib/queries/notifications";

export const metadata: Metadata = { title: "الإشعارات · مكتب الوفاء" };

// The bell 🔔 (D-48): every morning's summary of the last 30 days, each line opening its page.
export default function Page() {
  return (
    <>
      <PageHeader title="الإشعارات" eyebrow="ملخص كل يوم، وكل سطر بيفتح صفحته" />
      <Suspense fallback={<div className="h-64 rounded-card border border-line bg-card" aria-busy="true" />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const items = await getMyNotifications();
  return <NotificationsList items={items} />;
}
