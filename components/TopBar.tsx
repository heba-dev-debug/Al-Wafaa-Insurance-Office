import Link from "next/link";
import { Bell } from "lucide-react";
import { GlobalSearch } from "@/components/GlobalSearch";
import type { StaffViewer } from "@/lib/queries/types";
import { NewMenu } from "@/components/NewMenu";
import type { ShellCounts } from "@/components/SideNav";

// Sticky bar above every staff screen: the quick search (7.1), the "جديد" menu and the bell.
// The bell 🔔 (D-48) opens one's saved morning summaries; its number is what wasn't read yet.
export function TopBar({ viewer, counts }: { viewer: StaffViewer; counts: ShellCounts }) {
  const unread = counts.unread ?? 0;

  return (
    <div className="sticky top-0 z-20 -mx-4 flex items-center gap-3 border-b border-line bg-ground px-4 py-3 md:-mx-10 md:px-10 md:py-3.5">
      <GlobalSearch />

      <NewMenu permissions={viewer.permissions} />

      <Link
        href="/notifications"
        aria-label={unread > 0 ? `الإشعارات: ${unread} جديد` : "الإشعارات"}
        title="الإشعارات"
        className="relative flex size-11 shrink-0 items-center justify-center rounded-control border border-field-border bg-card text-heading"
      >
        <Bell className="size-5" strokeWidth={1.7} aria-hidden="true" />
        {unread > 0 && (
          <b className="num absolute -top-1.5 -left-1.5 rounded-pill bg-danger px-1.5 py-px text-[11px] text-on-ink">{unread}</b>
        )}
      </Link>
    </div>
  );
}
