import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { ReportDef } from "@/lib/reports";

// The reports (B, 7.5, D-37): one call to report_<key>(p) in the database, one page at a time.

export type ReportParams = { from?: string; to?: string; type?: string; company?: string; state?: string; page?: number; size?: number };
export type ReportResult = { total: number; rows: Record<string, unknown>[]; totals: Record<string, string | number> };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const REPORT_PAGE_SIZE = 50; // D-35

export async function runReport(def: ReportDef, params: ReportParams): Promise<ReportResult> {
  for (const p of def.permissions) await requirePermission(p);
  const p = {
    from: params.from && DATE.test(params.from) ? params.from : undefined,
    to: params.to && DATE.test(params.to) ? params.to : undefined,
    type: params.type && UUID.test(params.type) ? params.type : undefined,
    company: params.company && UUID.test(params.company) ? params.company : undefined,
    state: params.state && def.states?.some((s) => s.value === params.state) ? params.state : undefined,
    page: Math.max(1, Math.floor(params.page ?? 1)),
    size: Math.min(Math.max(1, Math.floor(params.size ?? REPORT_PAGE_SIZE)), 1000),
  };
  const supabase = await createClient();
  // report_<key>: every report has the same shape (p jsonb) → jsonb.
  const { data, error } = await supabase.rpc(`report_${def.key}` as "report_payments", { p });
  if (error) throw new Error(`report_${def.key}: ${error.message}`);
  const d = data as unknown as ReportResult;
  return { total: Number(d.total ?? 0), rows: d.rows ?? [], totals: d.totals ?? {} };
}
