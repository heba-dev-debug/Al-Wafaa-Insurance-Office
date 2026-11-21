import Link from "next/link";
import { formatCount } from "@/lib/format";
import { withQuery, type Query } from "@/lib/url";

export type FilterOption = { value: string; label: string; count?: number };

/**
 * Filter buttons above a list. Each one is a link that sets `?filter=` (or `param`)
 * and goes back to page 1; the server does the filtering.
 */
export function FilterChips({
  options,
  value,
  pathname,
  query,
  param = "filter",
  label = "فلترة",
}: {
  options: FilterOption[];
  value: string;
  pathname: string;
  query: Query;
  param?: string;
  label?: string;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option, i) => {
        const on = option.value === value;
        // The first option is the default, so it clears the param instead of repeating it.
        const href = withQuery(pathname, query, { [param]: i === 0 ? undefined : option.value, page: undefined });
        return (
          <Link
            key={option.value}
            href={href}
            scroll={false}
            aria-current={on ? "true" : undefined}
            className={`inline-flex min-h-control-sm items-center gap-1.5 rounded-small border px-3 text-sm font-medium transition-colors ${
              on ? "border-brand bg-brand text-on-brand" : "border-field-border bg-card text-text hover:bg-table-head"
            }`}
          >
            {option.label}
            {option.count !== undefined && <span className="num">{formatCount(option.count)}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
