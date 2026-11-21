"use client";

import { useState } from "react";
import { Database, LoaderCircle } from "lucide-react";
import { Button } from "@/components/Button";
import { Note } from "@/components/Note";
import { exportCounts, exportTablePage, logFullExport } from "@/lib/actions/export";
import { EXPORT_TABLES } from "@/lib/export-tables";
import { formatCount } from "@/lib/format";

// «تصدير كل البيانات» (7.7): one Excel file, one sheet per table, built in the browser page by page
// (D-35), with the progress per table. Amounts stay as they are in the database (text, D-15).

export function FullExport() {
  const [status, setStatus] = useState<{ table: string; done: number; all: number } | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setError(null);
    setResult(null);
    try {
      const counts = await exportCounts();
      if (!counts.ok) throw new Error(counts.error.message);
      const XLSX = await import("xlsx");
      const book = XLSX.utils.book_new();
      book.Workbook = { Views: [{ RTL: true }] };
      let total = 0;
      const failed: string[] = [];

      for (const { table, sheet } of EXPORT_TABLES) {
        const all = counts.data[table] ?? 0;
        const rows: Record<string, unknown>[] = [];
        setStatus({ table: sheet, done: 0, all });
        for (let page = 0; rows.length < all; page++) {
          const res = await exportTablePage(table, page);
          if (!res.ok) {
            failed.push(sheet);
            break;
          }
          if (res.data.length === 0) break;
          // Nested values (jsonb) as text, so every cell is plain.
          rows.push(...res.data.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v !== null && typeof v === "object" ? JSON.stringify(v) : v]))));
          setStatus({ table: sheet, done: rows.length, all });
        }
        XLSX.utils.book_append_sheet(book, rows.length ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([["ما في سجلات"]]), sheet.slice(0, 31));
        total += rows.length;
      }

      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hebron" }).format(new Date());
      XLSX.writeFile(book, `مكتب الوفاء - كل البيانات ${today}.xlsx`, { compression: true });
      await logFullExport(total, EXPORT_TABLES.length);
      setStatus(null);
      setResult(
        `انعمل الملف: ${formatCount(total)} سجل بـ ${formatCount(EXPORT_TABLES.length)} ورقة.` +
          (failed.length ? ` ما قدرنا نجيب: ${failed.join("، ")}.` : ""),
      );
    } catch (e) {
      setStatus(null);
      setError(e instanceof Error ? e.message : "ما زبط التصدير. جرّبي كمان مرة.");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="grid gap-x-6 gap-y-1 text-[13.5px] text-heading-2 sm:grid-cols-3">
        {EXPORT_TABLES.map((t) => (
          <li key={t.table}>{t.sheet}</li>
        ))}
      </ul>
      <Note tone="info">
        مش داخلين، عن قصد: أرقام الهويات والرخص الكاملة (مشفّرة، بيدخل آخر 4 أرقام بس)، وروابط التأكيد، وسجل التعديلات (إله شاشة لحاله).
      </Note>
      <div>
        <Button variant="primary" onClick={run} disabled={status !== null} icon={status ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Database className="size-4" aria-hidden="true" />}>
          {status ? "جاري التصدير…" : "تصدير كل البيانات (Excel)"}
        </Button>
      </div>
      <div aria-live="polite">
        {status && (
          <p className="text-heading-2">
            {status.table}: <span className="num">{formatCount(status.done)}</span> من <span className="num">{formatCount(status.all)}</span>
          </p>
        )}
        {result && <Note tone="info">{result}</Note>}
        {error && (
          <Note tone="danger" role="alert">
            {error}
          </Note>
        )}
      </div>
    </div>
  );
}
