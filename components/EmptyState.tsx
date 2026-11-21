import type { ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";

/** What a list shows when nothing matches. Say why, and what to do next. */
export function EmptyState({
  title,
  text,
  icon: Icon = Inbox,
  action,
}: {
  title: string;
  text?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <span className="mb-1 flex size-11 items-center justify-center rounded-[12px] bg-note-info-bg text-heading-2">
        <Icon className="size-5" strokeWidth={1.7} aria-hidden="true" />
      </span>
      <p className="font-medium text-heading">{title}</p>
      {text && <p className="max-w-sm text-sm text-muted">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
