import type { ReactNode } from "react";
import Link from "next/link";
import { DateText } from "@/components/DateText";
import { MoneyText } from "@/components/MoneyText";
import { OUTCOME } from "@/components/staff/today/TodayView";
import type { TimelineItem } from "@/lib/queries/types";

// «سجل المتابعة» on the customer file (4.3), on the design: the last 20 things that happened,
// newest first. What's in it comes from the database under RLS: no payments without finance.

const MESSAGE_STATUS: Record<string, string> = { opened: "انفتحت", sent: "انبعتت", delivered: "وصلت", read: "انقرت", failed: "ما وصلت" };

function line(e: TimelineItem): { dot: string; title: ReactNode } {
  switch (e.kind) {
    case "payment":
      return {
        dot: e.reversed ? "bg-neutral" : "bg-ok",
        title: (
          <Link href={`/finance/payments/${e.id}`} className="hover:underline">
            دفعة <MoneyText value={e.amount} tone={e.reversed ? undefined : "ok"} className={e.reversed ? "line-through" : ""} />
            {e.reversed && " (انصححت)"} <span className="num text-[13px] font-normal text-muted">{e.ref}</span>
          </Link>
        ),
      };
    case "receivable":
      return {
        dot: "bg-danger",
        title: (
          <Link href={`/finance/receivables/${e.id}`} className="hover:underline">
            دين <MoneyText value={e.amount} tone="danger" /> <span className="num text-[13px] font-normal text-muted">{e.ref}</span>
          </Link>
        ),
      };
    case "contact":
      return { dot: "bg-info", title: <>اتصال: {OUTCOME[e.outcome] ?? e.outcome}</> };
    case "whatsapp_message":
      return { dot: "bg-ok", title: <>رسالة واتساب {MESSAGE_STATUS[e.status] ?? ""}</> };
    case "whatsapp_call":
      return { dot: "bg-ok", title: "مكالمة واتساب" };
    case "policy_renewed":
      return { dot: "bg-gold", title: <>تجديد {e.type}</> };
    case "policy_new":
      return { dot: "bg-ink-2", title: <>بوليصة {e.type} جديدة</> };
  }
}

export function CustomerTimeline({ items }: { items: TimelineItem[] }) {
  if (!items.length) return <p className="text-muted">لسا ما صار إشي مع هالعميل.</p>;
  return (
    <ol className="flex flex-col gap-[18px]">
      {items.map((e, i) => {
        const l = line(e);
        return (
          <li key={i} className="flex gap-3">
            <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${l.dot}`} aria-hidden="true" />
            <div className="min-w-0">
              <div className="font-medium text-heading">{l.title}</div>
              <div className="text-[13px] text-muted">
                <DateText value={e.at} style="datetime" />
                {e.staff && <> · {e.staff}</>}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
