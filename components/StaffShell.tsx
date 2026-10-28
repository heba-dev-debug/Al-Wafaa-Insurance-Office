import type { ReactNode } from "react";
import type { StaffViewer } from "@/lib/queries/types";
import { MobileTabBar } from "@/components/MobileTabBar";
import { SideNav, type ShellCounts } from "@/components/SideNav";
import { TopBar } from "@/components/TopBar";

// The frame around every staff screen (task 2.1): sidebar from md up, bottom bar on phones.
export function StaffShell({
  viewer,
  counts,
  children,
}: {
  viewer: StaffViewer;
  counts: ShellCounts;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-sidebar shrink-0 overflow-y-auto md:block">
        <SideNav viewer={viewer} counts={counts} />
      </aside>
      <main className="flex min-w-0 flex-1 flex-col gap-6 px-4 pb-28 md:px-10 md:pb-14">
        <TopBar viewer={viewer} counts={counts} />
        {children}
      </main>
      <MobileTabBar viewer={viewer} counts={counts} />
    </div>
  );
}
