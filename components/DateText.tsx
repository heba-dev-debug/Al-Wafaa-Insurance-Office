import { formatDate, type DateStyle } from "@/lib/format";

/**
 * Dates in Palestine time (D-12): "20/10/2026" in tables, "الثلاثاء، 20 تشرين الأول 2026" in titles.
 * Takes "2026-10-20" or an ISO timestamp from the server.
 */
export function DateText({ value, style = "short" }: { value: string | null; style?: DateStyle }) {
  if (!value) return <span className="text-muted">—</span>;
  const text = formatDate(value, style);
  return (
    <time dateTime={value} className={style === "long" ? undefined : "num"}>
      {text}
    </time>
  );
}
