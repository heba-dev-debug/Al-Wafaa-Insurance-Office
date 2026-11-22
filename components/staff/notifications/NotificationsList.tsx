"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { markNotificationsRead } from "@/lib/actions/notifications";
import { formatDate } from "@/lib/format";
import type { StaffNotification } from "@/lib/queries/types";

// The saved summaries (D-48). Opening the page marks them read, so the bell's number goes.
export function NotificationsList({ items }: { items: StaffNotification[] }) {
  const router = useRouter();
  const anyUnread = items.some((n) => !n.read);

  useEffect(() => {
    if (!anyUnread) return;
    markNotificationsRead().then((res) => {
      if (res.ok) router.refresh();
    });
  }, [anyUnread, router]);

  if (items.length === 0) {
    return (
      <Card>
        <EmptyState title="ما في إشعارات لسا" text="كل يوم الصبح بينحفظ هون ملخص الشغل، إذا في إشي." />
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {items.map((n) => (
        <Card key={n.id} padded={false} className={n.read ? "" : "border-gold"}>
          <div className="flex items-center gap-2 px-[22px] pt-4 pb-2">
            <h2 className="flex-1 text-base font-semibold text-heading">{n.title}</h2>
            {!n.read && <span className="rounded-pill bg-gold px-2 py-0.5 text-[12px] font-semibold text-heading">جديد</span>}
            <span className="num text-sm text-muted">{formatDate(n.forDay)}</span>
          </div>
          <ul className="m-0 list-none p-0 pb-2">
            {n.lines.map((l, i) => (
              <li key={i} className="border-t border-line first:border-t-0">
                <Link href={l.url} className="flex min-h-11 items-center gap-2 px-[22px] py-2.5 text-text hover:bg-table-head">
                  <span className="flex-1">{l.text}</span>
                  <ChevronLeft className="size-4 text-muted" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
