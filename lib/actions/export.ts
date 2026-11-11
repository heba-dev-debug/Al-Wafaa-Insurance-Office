"use server";

import type { ActionResult } from "@/lib/actions/types";
import { EXPORT_TABLES } from "@/lib/export-tables";
import { requirePermission } from "@/lib/queries/session";
import { createClient } from "@/lib/supabase/server";

// The full data export for the manager (B, 7.7): every table page by page, read as the manager
// (RLS: the owner sees everything), so the browser builds the file without the server holding it.
// Only the owner with the export permission; the export is logged (log_export).

const PAGE = 1000; // the API's page size

// Tables that don't go out whole: staff without login details (user_id, email, MFA).
const COLUMNS: Record<string, string> = {
  staff: "id, name, username, role, phone, is_active, activated_at, archived_at, archive_reason, created_at",
};

async function requireOwnerExport() {
  const viewer = await requirePermission("export");
  if (viewer.role !== "owner") throw new Error("forbidden");
  return viewer;
}

/** How many rows each table has, to show the progress. */
export async function exportCounts(): Promise<ActionResult<Record<string, number>>> {
  try {
    await requireOwnerExport();
  } catch {
    return { ok: false, error: { code: "forbidden", message: "تصدير كل البيانات للمدير بس." } };
  }
  const supabase = await createClient();
  const out: Record<string, number> = {};
  await Promise.all(
    EXPORT_TABLES.map(async ({ table }) => {
      const { count } = await supabase.from(table as "customers").select("*", { count: "exact", head: true });
      out[table] = count ?? 0;
    }),
  );
  return { ok: true, data: out };
}

/** One page of one table. */
export async function exportTablePage(table: string, page: number): Promise<ActionResult<Record<string, unknown>[]>> {
  try {
    await requireOwnerExport();
  } catch {
    return { ok: false, error: { code: "forbidden", message: "تصدير كل البيانات للمدير بس." } };
  }
  if (!EXPORT_TABLES.some((t) => t.table === table)) return { ok: false, error: { code: "invalid_input", message: "الجدول مش معروف." } };
  const supabase = await createClient();
  const from = Math.max(0, Math.floor(page)) * PAGE;
  const { data, error } = await supabase
    .from(table as "customers")
    .select(COLUMNS[table] ?? "*")
    .order("id")
    .range(from, from + PAGE - 1);
  if (error) return { ok: false, error: { code: "unknown", message: `${table}: ${error.message}` } };
  return { ok: true, data: (data ?? []) as unknown as Record<string, unknown>[] };
}

/** Log the full export once it's built (R-15). */
export async function logFullExport(rows: number, tables: number): Promise<ActionResult<null>> {
  await requireOwnerExport();
  const supabase = await createClient();
  await supabase.rpc("log_export", { p_report: "all_data", p_format: "xlsx", p_filters: { tables }, p_rows: rows });
  return { ok: true, data: null };
}
