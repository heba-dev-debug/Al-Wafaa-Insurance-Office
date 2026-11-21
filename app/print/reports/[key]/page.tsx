import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AutoPrint } from "@/components/staff/reports/AutoPrint";
import { cell } from "@/components/staff/reports/ReportView";
import { MoneyText } from "@/components/MoneyText";
import { formatCount, formatDate } from "@/lib/format";
import { runReport } from "@/lib/queries/reports";
import { requirePermission } from "@/lib/queries/session";
import type { Money } from "@/lib/queries/types";
import { reportByKey } from "@/lib/reports";
import { one } from "@/lib/url";

// The print page of a report (7.6, D-37): the whole period on A4, the office's name, the filters,
// the totals, and the browser's «حفظ كـ PDF». Outside the staff shell, so nothing else prints.
// Up to 2,000 rows; more than that goes to Excel.

export const metadata: Metadata = { title: "طباعة تقرير · مكتب الوفاء", robots: { index: false } };

const MAX = 2000;

export default function Page({ params, searchParams }: PageProps<"/print/reports/[key]">) {
  return (
    <Suspense fallback={<p className="p-8">جاري التحضير…</p>}>
      <PrintReport params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function PrintReport({ params, searchParams }: Pick<PageProps<"/print/reports/[key]">, "params" | "searchParams">) {
  const viewer = await requirePermission("export");
  const { key } = await params;
  const def = reportByKey(key);
  if (!def) notFound();
  if (!def.permissions.every((p) => viewer.permissions.includes(p))) redirect(`/no-access?need=${def.permissions.join(",")}`);
  const q = await searchParams;
  const filters = { from: one(q.from), to: one(q.to), type: one(q.type), company: one(q.company), state: one(q.state) };

  const first = await runReport(def, { ...filters, page: 1, size: 1000 });
  const rows = [...first.rows];
  if (first.total > 1000) rows.push(...(await runReport(def, { ...filters, page: 2, size: 1000 })).rows);
  const shown = rows.slice(0, MAX);
  const totals = Object.entries(first.totals);

  return (
    <div className="mx-auto w-full max-w-[1100px] bg-white p-6 text-[12px] text-heading print:p-0">
      <style>{"@page { size: A4 landscape; margin: 12mm; } @media print { body { background: white; } }"}</style>
      <header className="mb-4 flex items-start justify-between gap-4 border-b border-line pb-3">
        <div>
          <p className="text-[11px] text-muted">مكتب الوفاء للتأمين</p>
          <h1 className="text-lg font-semibold">{def.title}</h1>
          <p className="text-muted">
            من <span className="num">{filters.from ? formatDate(filters.from) : "أول الشهر"}</span> لحد{" "}
            <span className="num">{filters.to ? formatDate(filters.to) : "اليوم"}</span>
            {def.periodOf ? ` · حسب ${def.periodOf}` : ""} · <span className="num">{formatCount(first.total)}</span> سطر
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <AutoPrint />
          <p className="text-[11px] text-muted">
            طُبع <span className="num">{formatDate(new Date().toISOString(), "datetime")}</span> · {viewer.name}
          </p>
        </div>
      </header>

      {totals.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1">
          <span className="font-semibold">المجموع:</span>
          {totals.map(([k, v]) => (
            <span key={k}>
              {def.totals === "money" ? (
                <MoneyText value={{ amount: String(v), currency: k as Money["currency"] }} />
              ) : (
                <>
                  {(typeof def.totals === "object" && def.totals.labels?.[k]) || k}: <span className="num">{formatCount(Number(v))}</span>
                </>
              )}
            </span>
          ))}
        </div>
      )}

      <table className="w-full border-collapse">
        <thead>
          <tr>
            {def.columns.map((c) => (
              <th key={c.key} className="border border-grid bg-table-head px-2 py-1.5 text-start font-semibold">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, i) => (
            <tr key={i} className="break-inside-avoid">
              {def.columns.map((c) => (
                <td key={c.key} className={`border border-grid px-2 py-1 ${c.kind === "money" || c.kind === "number" ? "text-end" : ""}`}>
                  {cell(c, row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {first.total > MAX && (
        <p className="mt-3 text-muted">
          الطباعة بتعرض أول <span className="num">{formatCount(MAX)}</span> سطر من <span className="num">{formatCount(first.total)}</span>. للكل، صدّري Excel.
        </p>
      )}
    </div>
  );
}
