"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { signOut } from "@/lib/actions/auth";
import type { StaffViewer } from "@/lib/queries/types";
import { ROLE_LABEL, isActive, visibleGroups } from "@/components/staff/nav";

export type ShellCounts = { today: number; assignedToMe: number };

export function SideNav({
  viewer,
  counts,
  onNavigate,
}: {
  viewer: StaffViewer;
  counts: ShellCounts;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const groups = visibleGroups(viewer.permissions);

  return (
    <div className="flex min-h-full flex-col gap-[22px] bg-ink px-4 py-[26px] text-on-ink">
      <Link href="/today" onClick={onNavigate} className="flex items-center gap-3 rounded-control px-2">
        <span className="flex size-11 items-center justify-center rounded-[12px] bg-ink-2 text-gold">
          <ShieldCheck className="size-[26px]" strokeWidth={1.7} aria-hidden="true" />
        </span>
        <span>
          <span className="block text-lg font-bold">مكتب الوفاء</span>
          <span className="block text-sm text-on-ink-faint">للتأمين</span>
        </span>
      </Link>

      <nav aria-label="القائمة الرئيسية" className="flex flex-col gap-0.5">
        {groups.map((group, i) => (
          <div key={group.title ?? i} className="flex flex-col gap-0.5">
            {group.title && (
              <div className="px-3.5 pt-4 pb-1 text-[11.5px] tracking-[0.3px] text-nav-group">
                {group.title}
              </div>
            )}
            {group.items.map(({ href, label, icon: Icon, badge }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-10 items-center gap-3 rounded-control px-3.5 py-2 text-md transition-colors focus-visible:outline-2 focus-visible:outline-gold ${
                    active ? "bg-ink-3 font-medium text-on-ink" : "text-nav-text hover:bg-nav-hover hover:text-on-ink"
                  }`}
                >
                  <Icon className="size-5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
                  {label}
                  {badge === "today" && counts.today > 0 && (
                    <span className="num ms-auto rounded-pill bg-gold px-[9px] py-0.5 text-xs font-semibold text-ink">
                      {counts.today}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="mt-auto flex items-center gap-3 border-t border-nav-line px-2 pt-[18px]">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-ink-3 font-semibold text-gold">
          {viewer.name.charAt(0)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{viewer.name}</span>
          <span className="block text-[12.5px] text-on-ink-faint">{ROLE_LABEL[viewer.role]}</span>
        </span>
        <Link
          href="/account"
          onClick={onNavigate}
          aria-label="حسابي: تغيير كلمة السر"
          title="تغيير كلمة السر"
          className="flex size-11 items-center justify-center rounded-control text-nav-text hover:bg-nav-hover hover:text-on-ink"
        >
          <KeyRound className="size-5" strokeWidth={1.7} aria-hidden="true" />
        </Link>
        <form action={signOut}>
          <button
            type="submit"
            aria-label="تسجيل الخروج"
            className="flex size-11 items-center justify-center rounded-control text-nav-text hover:bg-nav-hover hover:text-on-ink"
          >
            <LogOut className="size-5" strokeWidth={1.7} aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
