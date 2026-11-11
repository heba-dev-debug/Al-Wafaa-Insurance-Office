"use server";

import type { ActionResult } from "@/lib/actions/types";
import { runReport, type ReportParams } from "@/lib/queries/reports";
import { requirePermission } from "@/lib/queries/session";
import { reportByKey } from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";

// Exporting a report (B, 7.6, D-37): the rows come page by page from the same database function
// the screen uses, and every export is logged (log_export). Exporting needs the export permission.

export const EXPORT_PAGE_SIZE = 500;

/** One page of a report's rows for the Excel file. */
export async function exportReportPage(
  key: string,
  params: ReportParams,
  page: number,
): Promise<ActionResult<{ rows: Record<string, unknown>[]; total: number }>> {
  await requirePermission("export");
  const def = reportByKey(key);
  if (!def) return { ok: false, error: { code: "not_found", message: "التقرير مش موجود." } };
  const res = await runReport(def, { ...params, page, size: EXPORT_PAGE_SIZE });
  return { ok: true, data: { rows: res.rows, total: res.total } };
}

/** Log an export: who, which report, which filters, how many rows, Excel or PDF (R-15). */
export async function logExport(key: string, format: "xlsx" | "pdf", params: ReportParams, rows: number): Promise<ActionResult<null>> {
  await requirePermission("export");
  if (!reportByKey(key)) return { ok: false, error: { code: "not_found", message: "التقرير مش موجود." } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("log_export", { p_report: key, p_format: format, p_filters: params, p_rows: rows });
  if (error || data !== true) return { ok: false, error: { code: "forbidden", message: "التصدير بيحتاج صلاحية «التصدير»." } };
  return { ok: true, data: null };
}
