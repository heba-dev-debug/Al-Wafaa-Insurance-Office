import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { formatCount } from "@/lib/format";
import type { Page } from "@/lib/queries/types";
import { withQuery, type Query } from "@/lib/url";

export type Column<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** The value sent as ?sort= when this column can be sorted (the server sorts). */
  sortKey?: string;
  align?: "start" | "end";
  /** Header only for screen readers, like the actions column. */
  srOnlyHeader?: boolean;
};

export type SortState = { key?: string; dir?: "asc" | "desc" };

/**
 * One page of rows from the server (D-35). Sorting and paging are links (?sort=&dir=&page=),
 * the table scrolls sideways inside its own box on phones, and an empty page shows `empty`.
 */
export function DataTable<T>({
  columns,
  data,
  rowKey,
  pathname,
  query,
  sort = {},
  caption,
  empty,
  footer,
}: {
  columns: Column<T>[];
  data: Page<T>;
  rowKey: (row: T) => string;
  pathname: string;
  query: Query;
  sort?: SortState;
  caption?: string;
  empty?: ReactNode;
  footer?: ReactNode;
}) {
  if (data.rows.length === 0) {
    return <>{empty ?? <EmptyState title="ما في نتائج" text="ما في إشي بيطابق هالبحث أو الفلتر." />}</>;
  }

  return (
    <>
      <div className="relative max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={caption ?? "جدول"}>
        <table className="w-full border-collapse">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={
                    col.sortKey && sort.key === col.sortKey ? (sort.dir === "desc" ? "descending" : "ascending") : undefined
                  }
                  className={`whitespace-nowrap border-x border-b-2 border-x-grid border-b-table-head-line bg-table-head first:border-r-0 last:border-l-0 px-4 py-3 text-sm font-semibold text-heading ${
                    col.align === "end" ? "text-end" : "text-start"
                  }`}
                >
                  {col.srOnlyHeader ? (
                    <span className="sr-only">{col.header}</span>
                  ) : col.sortKey ? (
                    <SortLink col={col} sort={sort} pathname={pathname} query={query} />
                  ) : (
                    col.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={rowKey(row)} className="hover:bg-table-head/60">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`whitespace-nowrap border border-grid px-4 first:border-r-0 last:border-l-0 py-[13px] align-middle text-base ${
                      col.align === "end" ? "text-end" : "text-start"
                    }`}
                  >
                    {col.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination data={data} pathname={pathname} query={query} extra={footer} />
    </>
  );
}

function SortLink<T>({ col, sort, pathname, query }: { col: Column<T>; sort: SortState; pathname: string; query: Query }) {
  const active = sort.key === col.sortKey;
  const nextDir = active && sort.dir !== "desc" ? "desc" : "asc";
  const Icon = !active ? ArrowUpDown : sort.dir === "desc" ? ArrowDown : ArrowUp;
  return (
    <Link
      href={withQuery(pathname, query, { sort: col.sortKey, dir: nextDir, page: undefined })}
      scroll={false}
      className="inline-flex items-center gap-1.5 hover:text-heading-2"
    >
      {col.header}
      <Icon className={`size-3.5 ${active ? "" : "opacity-40"}`} aria-hidden="true" />
    </Link>
  );
}

function Pagination<T>({
  data,
  pathname,
  query,
  extra,
}: {
  data: Page<T>;
  pathname: string;
  query: Query;
  extra?: ReactNode;
}) {
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const from = (data.page - 1) * data.pageSize + 1;
  const to = from + data.rows.length - 1;
  const link = (page: number) => withQuery(pathname, query, { page: page === 1 ? undefined : page });
  const navClass =
    "inline-flex min-h-control-sm items-center gap-1 rounded-small border border-field-border bg-card px-3 text-sm font-medium text-text hover:bg-table-head";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-2 px-[22px] py-3.5 text-muted">
      <div className="flex flex-wrap items-center gap-3">
        {extra}
        <span>
          <span className="num">
            {formatCount(from)}–{formatCount(to)}
          </span>{" "}
          من <span className="num">{formatCount(data.total)}</span>
        </span>
      </div>
      {pages > 1 && (
        <nav aria-label="الصفحات" className="flex items-center gap-2">
          {data.page > 1 ? (
            <Link href={link(data.page - 1)} className={navClass} rel="prev">
              <ChevronRight className="size-4" aria-hidden="true" />
              السابقة
            </Link>
          ) : null}
          <span className="text-sm">
            صفحة <span className="num">{formatCount(data.page)}</span> من <span className="num">{formatCount(pages)}</span>
          </span>
          {data.page < pages ? (
            <Link href={link(data.page + 1)} className={navClass} rel="next">
              التالية
              <ChevronLeft className="size-4" aria-hidden="true" />
            </Link>
          ) : null}
        </nav>
      )}
    </div>
  );
}
