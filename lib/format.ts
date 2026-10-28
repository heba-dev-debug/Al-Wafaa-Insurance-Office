import type { Money } from "@/lib/queries/types";

// Display rules (docs/BUILD.md): money and dates are formatted here and nowhere else.

export const TZ = "Asia/Hebron"; // D-12

// --- Money (D-15): pure text formatting, no arithmetic on amounts ---

const CURRENCY: Record<Money["currency"], { symbol: string; before: boolean; decimals: number }> = {
  ILS: { symbol: "₪", before: true, decimals: 2 },
  USD: { symbol: "$", before: true, decimals: 2 },
  JOD: { symbol: "د.أ", before: false, decimals: 3 },
};

/** "1250.5" → "1,250.50". Works on the string, so big amounts keep every digit. */
export function formatAmount(amount: string, decimals = 2, compact = false): string {
  const trimmed = amount.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return trimmed;
  const negative = trimmed.startsWith("-");
  const [int, frac = ""] = trimmed.replace("-", "").split(".");
  const grouped = int.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  let fraction = frac.padEnd(decimals, "0");
  if (compact && /^0*$/.test(fraction)) fraction = "";
  return `${negative ? "-" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
}

/** { "1250.00", ILS } → "₪ 1,250.00"; JOD → "1,250.000 د.أ". */
export function formatMoney(money: Money, { compact = false } = {}): string {
  const c = CURRENCY[money.currency];
  const n = formatAmount(money.amount, c.decimals, compact);
  return c.before ? `${c.symbol} ${n}` : `${n} ${c.symbol}`;
}

// --- Dates (D-12): always in Palestine time ---

export type DateStyle = "short" | "long" | "datetime" | "time";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function toDate(value: string | Date): { date: Date; dateOnly: boolean } {
  if (value instanceof Date) return { date: value, dateOnly: false };
  if (DATE_ONLY.test(value)) {
    // A calendar date has no time zone: pin it to noon UTC so it never moves a day.
    const [y, m, d] = value.split("-").map(Number);
    return { date: new Date(Date.UTC(y, m - 1, d, 12)), dateOnly: true };
  }
  return { date: new Date(value), dateOnly: false };
}

const OPTIONS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  short: { day: "2-digit", month: "2-digit", year: "numeric" },
  long: { weekday: "long", day: "numeric", month: "long", year: "numeric" },
  datetime: { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false },
  time: { hour: "2-digit", minute: "2-digit", hour12: false },
};

/** "20/10/2026", "الثلاثاء، 20 تشرين الأول 2026", "20/10/2026 10:42", "10:42". */
export function formatDate(value: string | Date, style: DateStyle = "short"): string {
  const { date, dateOnly } = toDate(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const locale = style === "long" ? "ar-PS-u-nu-latn" : "en-GB";
  const text = new Intl.DateTimeFormat(locale, { ...OPTIONS[style], timeZone: dateOnly ? "UTC" : TZ }).format(date);
  return style === "datetime" ? text.replace(",", "") : text;
}

/** daysLeft comes from the server (D-36). 0 → "اليوم", -1 → "انتهت أمس", 3 → "بعد 3 أيام". */
export function daysLeftLabel(daysLeft: number): string {
  const n = Math.abs(daysLeft);
  if (daysLeft === 0) return "اليوم";
  if (daysLeft === 1) return "بكرة";
  if (daysLeft === -1) return "انتهت أمس";
  const span = n === 2 ? "يومين" : n <= 10 ? `${n} أيام` : `${n} يوم`;
  return daysLeft > 0 ? `بعد ${span}` : `انتهت من ${span}`;
}

/** Western digits with thousands separators: 1248 → "1,248". */
export function formatCount(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}
