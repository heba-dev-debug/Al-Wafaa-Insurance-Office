import type { ComponentProps, ReactNode } from "react";

/** The white card. `padded` adds the 20×22 padding; leave it off for cards that hold a table. */
export function Card({
  padded = true,
  className = "",
  ...props
}: ComponentProps<"section"> & { padded?: boolean }) {
  return (
    <section
      className={`min-w-0 rounded-card border border-line bg-card ${padded ? "px-[22px] py-5" : "overflow-hidden"} ${className}`}
      {...props}
    />
  );
}

/** Card heading row: title on one side, chips or actions on the other. */
export function CardHeader({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-[22px] pt-[18px] pb-3.5">
      <h2 className="flex-1 text-lg font-semibold text-heading">{title}</h2>
      {children}
    </div>
  );
}

/** A number card, like the four at the top of "شغل اليوم". `dark` is the ink one. */
export function KpiCard({
  label,
  value,
  sub,
  subTone = "muted",
  dark = false,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  subTone?: "muted" | "danger" | "ok";
  dark?: boolean;
}) {
  const subColor = dark
    ? "text-on-ink-muted"
    : { muted: "text-muted", danger: "text-danger", ok: "text-ok" }[subTone];
  return (
    <div
      className={`min-w-0 rounded-card border px-4 py-3.5 sm:px-[22px] sm:py-5 ${
        dark ? "border-gold bg-ink text-on-ink" : "border-line bg-card"
      }`}
    >
      <div className={`text-base ${dark ? "text-on-ink-muted" : "text-muted"}`}>{label}</div>
      <div className={`mt-1.5 text-[22px] font-semibold sm:text-kpi ${dark ? "text-gold" : "text-heading"}`}>
        <span className="num">{value}</span>
      </div>
      {sub && <div className={`mt-1 text-xs sm:text-sm ${subColor}`}>{sub}</div>}
    </div>
  );
}

/** Grid for KpiCards: 2 per row on phones, as many as fit from there up. */
export function KpiGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(200px,1fr))] sm:gap-4">{children}</div>
  );
}
