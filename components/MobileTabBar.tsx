"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ellipsis, X } from "lucide-react";
import type { StaffViewer } from "@/lib/queries/types";
import { MOBILE_TABS, allowed, isActive } from "@/components/staff/nav";
import { SideNav, type ShellCounts } from "@/components/SideNav";

// Bottom bar under md. "المزيد" opens the full menu as a sheet.
export function MobileTabBar({ viewer, counts }: { viewer: StaffViewer; counts: ShellCounts }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const tabs = allowed(MOBILE_TABS, viewer.permissions);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  const tabClass = (active: boolean) =>
    `flex min-h-11 flex-1 flex-col items-center justify-center gap-[3px] text-[11.5px] ${
      active ? "font-semibold text-heading" : "text-muted"
    }`;

  return (
    <>
      <nav
        aria-label="التنقل السريع"
        className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-line bg-card px-2 pt-2 pb-[max(18px,env(safe-area-inset-bottom))] md:hidden"
      >
        {tabs.map(({ href, label, icon: Icon }) => {
          const active = !menuOpen && isActive(pathname, href);
          return (
            <Link key={href} href={href} aria-current={active ? "page" : undefined} className={tabClass(active)}>
              <Icon className="size-5" strokeWidth={1.7} aria-hidden="true" />
              {label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
          className={tabClass(menuOpen)}
        >
          <Ellipsis className="size-5" strokeWidth={1.7} aria-hidden="true" />
          المزيد
        </button>
      </nav>

      {menuOpen && (
        <div id="mobile-menu" role="dialog" aria-modal="true" aria-label="القائمة" className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="سكّر القائمة"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-heading/50"
          />
          <div className="absolute inset-y-0 start-0 w-[min(300px,85vw)] overflow-y-auto">
            <SideNav viewer={viewer} counts={counts} onNavigate={() => setMenuOpen(false)} />
            <button
              type="button"
              autoFocus
              onClick={() => setMenuOpen(false)}
              aria-label="سكّر القائمة"
              className="absolute top-6 end-3 flex size-11 items-center justify-center rounded-control text-nav-text hover:bg-nav-hover"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
