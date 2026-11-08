import { formatMoney } from "@/lib/format";
import type { Money } from "@/lib/queries/types";

/**
 * The only way to show an amount (D-15): "₪ 1,250.00", left to right, digits lined up.
 * `tone` colors it: ok for money in, danger for what is owed. `compact` drops ".00" (KPIs).
 */
export function MoneyText({
  value,
  tone,
  compact = false,
  className = "",
}: {
  value: Money | null;
  tone?: "ok" | "danger";
  compact?: boolean;
  className?: string;
}) {
  if (!value) return <span className="text-muted">—</span>;
  const color = tone === "ok" ? "text-ok" : tone === "danger" ? "text-danger" : "";
  // whitespace-nowrap: the currency sign never ends up on a line apart from its amount.
  return <span className={`num whitespace-nowrap font-semibold ${color} ${className}`}>{formatMoney(value, { compact })}</span>;
}
