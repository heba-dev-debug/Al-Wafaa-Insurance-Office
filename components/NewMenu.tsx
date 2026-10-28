"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import { NEW_ITEMS, allowed } from "@/components/staff/nav";
import type { Permission } from "@/lib/queries/types";

// The "جديد" menu. Closes on navigation, outside click and Escape.
export function NewMenu({ permissions }: { permissions: Permission[] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();
  const items = allowed(NEW_ITEMS, permissions);

  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  useEffect(() => {
    const close = (e: MouseEvent | KeyboardEvent) => {
      const details = ref.current;
      if (!details?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !details.contains(e.target as Node)) {
        details.open = false;
        if (e instanceof KeyboardEvent) details.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <details ref={ref} className="relative">
      <summary className="flex min-h-control cursor-pointer list-none items-center gap-2 rounded-control bg-ink px-3.5 font-medium text-on-ink hover:bg-ink-2 md:px-[18px] [&::-webkit-details-marker]:hidden">
        <Plus className="size-5" strokeWidth={1.7} aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">جديد</span>
      </summary>
      <div className="absolute end-0 top-[calc(100%+6px)] z-30 flex min-w-[200px] flex-col rounded-[12px] border border-line bg-card p-1.5 shadow-[0_8px_24px_rgba(14,36,51,0.10)]">
        {items.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex items-center gap-2.5 rounded-small px-3 py-2.5 font-medium text-text hover:bg-table-head"
          >
            <Icon className="size-5" strokeWidth={1.7} aria-hidden="true" />
            {label}
          </Link>
        ))}
      </div>
    </details>
  );
}
