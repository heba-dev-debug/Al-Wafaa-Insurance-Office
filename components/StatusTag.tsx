import type { ReactNode } from "react";

// The five status colors (D-10). Always with a text label, never color alone.
export type StatusTone = "danger" | "warn" | "ok" | "neutral" | "info";

const TONE: Record<StatusTone, string> = {
  danger: "bg-danger-bg text-danger",
  warn: "bg-warn-bg text-warn",
  ok: "bg-ok-bg text-ok",
  neutral: "bg-neutral-bg text-neutral",
  info: "bg-info-bg text-info",
};

export function StatusTag({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill px-2.5 py-1 text-[12.5px] font-medium ${TONE[tone]}`}
    >
      {children}
    </span>
  );
}

/** Tone for a document from its daysLeft (from the server): expired red, ≤3 days orange, else grey. */
export function toneForDaysLeft(daysLeft: number): StatusTone {
  if (daysLeft < 0) return "danger";
  if (daysLeft <= 3) return "warn";
  return "neutral";
}
