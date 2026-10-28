import Link from "next/link";
import { Bell, Search } from "lucide-react";
import type { StaffViewer } from "@/lib/queries/types";
import { NewMenu } from "@/components/NewMenu";
import type { ShellCounts } from "@/components/SideNav";

// Sticky bar above every staff screen: search, the "جديد" menu and the bell.
// The search box becomes GlobalSearch with live results in task 7.1.
export function TopBar({ viewer, counts }: { viewer: StaffViewer; counts: ShellCounts }) {
  const canFollowUp = viewer.permissions.includes("followup");

  return (
    <div className="sticky top-0 z-20 -mx-4 flex items-center gap-3 border-b border-line bg-ground px-4 py-3 md:-mx-10 md:px-10 md:py-3.5">
      <label className="flex min-h-[46px] min-w-0 flex-1 items-center gap-2.5 rounded-[12px] border border-search-border bg-card px-3.5 text-muted focus-within:border-ink-2">
        <Search className="size-5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
        <span className="sr-only">بحث بكل النظام</span>
        <input
          type="search"
          placeholder="ابحث بكل النظام: اسم، هاتف، رقم لوحة، بوليصة، سند، أو دفتر وصفحة"
          className="min-w-0 flex-1 bg-transparent text-base text-text outline-none placeholder:text-muted"
        />
      </label>

      <NewMenu permissions={viewer.permissions} />

      {canFollowUp && (
        <Link
          href="/messages"
          aria-label={`التنبيهات: ${counts.assignedToMe} محوّلة إلك`}
          className="relative flex size-11 shrink-0 items-center justify-center rounded-control border border-field-border bg-card text-ink"
        >
          <Bell className="size-5" strokeWidth={1.7} aria-hidden="true" />
          {counts.assignedToMe > 0 && (
            <b className="num absolute -top-1.5 -left-1.5 rounded-pill bg-danger px-1.5 py-px text-[11px] text-on-ink">
              {counts.assignedToMe}
            </b>
          )}
        </Link>
      )}
    </div>
  );
}
