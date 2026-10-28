import type { ReactNode } from "react";
import { Info, ShieldCheck, TriangleAlert, type LucideIcon } from "lucide-react";

// The info and warning boxes from the design ("بعد 5 محاولات غلط…", "الدفعة بعد الحفظ ما بتنحذف…").

const TONE = {
  info: { box: "border-note-info-border bg-note-info-bg text-info", icon: Info },
  warn: { box: "border-note-warn-border bg-note-warn-bg text-note-warn-text", icon: TriangleAlert },
  danger: { box: "border-danger-border bg-danger-bg text-danger", icon: TriangleAlert },
  secure: { box: "border-note-info-border bg-note-info-bg text-info", icon: ShieldCheck },
} satisfies Record<string, { box: string; icon: LucideIcon }>;

export function Note({
  tone = "info",
  title,
  children,
  role,
}: {
  tone?: keyof typeof TONE;
  title?: ReactNode;
  children: ReactNode;
  /** "alert" for an error that just appeared, so screen readers say it. */
  role?: "alert" | "status";
}) {
  const { box, icon: Icon } = TONE[tone];
  return (
    <div role={role} className={`flex items-start gap-3 rounded-[12px] border px-4 py-3.5 text-base ${box}`}>
      <Icon className="mt-0.5 size-[18px] shrink-0" strokeWidth={1.7} aria-hidden="true" />
      <div className="min-w-0">
        {title && <div className="font-semibold">{title}</div>}
        <div>{children}</div>
      </div>
    </div>
  );
}
