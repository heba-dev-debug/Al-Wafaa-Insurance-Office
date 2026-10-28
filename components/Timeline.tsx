import type { ReactNode } from "react";

export type TimelineItem = {
  id: string;
  title: ReactNode;
  meta?: ReactNode;
  /** current = gold dot (the policy now), danger = red (expired, no answer). */
  tone?: "default" | "current" | "danger";
};

const DOT: Record<NonNullable<TimelineItem["tone"]>, string> = {
  default: "bg-on-ink-muted",
  current: "bg-gold",
  danger: "bg-danger",
};

/** Follow-up history and renewals on the customer file, newest first. */
export function Timeline({ items, label }: { items: TimelineItem[]; label?: string }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-[18px] p-0" aria-label={label}>
      {items.map((item) => (
        <li key={item.id} className="flex gap-3">
          <span className={`mt-1.5 size-2.5 shrink-0 rounded-pill ${DOT[item.tone ?? "default"]}`} aria-hidden="true" />
          <div className="min-w-0">
            <div className="font-medium">{item.title}</div>
            {item.meta && <div className="text-[12.5px] text-muted">{item.meta}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}
