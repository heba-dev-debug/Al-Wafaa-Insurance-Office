"use client";

import { useState } from "react";
import { FileSpreadsheet, Printer } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { exportReportPage, logExport } from "@/lib/actions/reports";
import { formatDate } from "@/lib/format";
import type { ReportParams } from "@/lib/queries/reports";
import type { ReportColumn, ReportDef } from "@/lib/reports";

// «Excel» and «طباعة / PDF» on a report (7.6, D-37). Excel is built in the browser (SheetJS, loaded
// only when pressed) from the same database function, 500 rows at a time with a progress bar.
// PDF is the print page and the browser's «حفظ كـ PDF», so Arabic comes out right. Both logged.

// What a cell holds in the file: money and counts as numbers, dates as dd/mm/yyyy, labels in Arabic.
function value(col: ReportColumn, row: Record<string, unknown>): string | number {
  const v = row[col.key];
  if (v === null || v === undefined || v === "") return "";
  switch (col.kind) {
    case "money":
    case "number":
      return Number(v);
    case "date":
      return formatDate(String(v));
    case "datetime":
      return formatDate(String(v), "datetime");
    case "bool":
      return v ? "آه" : "لأ";
    case "enum":
      return col.labels?.[String(v)] ?? String(v);
    default:
      return String(v);
  }
}

export function ExportButtons({ def, params, total }: { def: ReportDef; params: ReportParams; total: number }) {
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function excel() {
    setError(null);
    setProgress("0%");
    try {
      const XLSX = await import("xlsx");
      const rows: Record<string, unknown>[] = [];
      let all = total;
      for (let page = 1; rows.length < all; page++) {
        const res = await exportReportPage(def.key, params, page);
        if (!res.ok) throw new Error(res.error.message);
        all = res.data.total;
        if (res.data.rows.length === 0) break;
        rows.push(...res.data.rows);
        setProgress(`${Math.min(100, Math.round((rows.length * 100) / Math.max(all, 1)))}%`);
      }
      const hasMoney = def.columns.some((c) => c.kind === "money");
      const header = [...def.columns.map((c) => c.header), ...(hasMoney ? ["العملة"] : [])];
      const body = rows.map((r) => [...def.columns.map((c) => value(c, r)), ...(hasMoney ? [String(r.currency ?? "ILS")] : [])]);
      const sheet = XLSX.utils.aoa_to_sheet([header, ...body]);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, def.title.slice(0, 31));
      book.Workbook = { Views: [{ RTL: true }] };
      XLSX.writeFile(book, `${def.title} ${params.from ?? ""} ${params.to ?? ""}.xlsx`.trim());
      await logExport(def.key, "xlsx", params, rows.length);
      setProgress(null);
    } catch (e) {
      setProgress(null);
      setError(e instanceof Error ? e.message : "ما زبط التصدير. جرّبي كمان مرة.");
    }
  }

  async function print() {
    setError(null);
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
    const res = await logExport(def.key, "pdf", params, total);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    window.open(`/print/reports/${def.key}?${q.toString()}`, "_blank", "noopener");
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={excel} disabled={progress !== null || total === 0} className={buttonClass("secondary", "sm")}>
          <FileSpreadsheet className="size-4" aria-hidden="true" />
          {progress ? `Excel… ${progress}` : "Excel"}
        </button>
        <button type="button" onClick={print} disabled={total === 0} className={buttonClass("secondary", "sm")}>
          <Printer className="size-4" aria-hidden="true" />
          طباعة / PDF
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
