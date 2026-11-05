import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { AuditAction, AuditCategory, AuditEntry, Page } from "@/lib/queries/types";

// The audit log (A, 3.6, D-17): reading only. Nobody writes it but the database's own triggers.

export const AUDIT_CATEGORIES: AuditCategory[] = ["all", "finance", "customers", "policies", "archive", "security"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PAGE_SIZE = 50; // D-35

/** One page of the log, newest first. Pass table and recordId for one record's history. */
export async function getAuditLog(params: {
  category?: AuditCategory;
  q?: string;
  staffId?: string;
  table?: string;
  recordId?: string;
  from?: string;
  to?: string;
  page?: number;
}): Promise<Page<AuditEntry>> {
  await requirePermission("audit");
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("audit_list", {
    p_category: params.category && AUDIT_CATEGORIES.includes(params.category) ? params.category : "all",
    p_q: params.q?.trim().slice(0, 100) || undefined,
    p_staff: params.staffId && UUID.test(params.staffId) ? params.staffId : undefined,
    p_table: params.table && /^[a-z_]{2,40}$/.test(params.table) ? params.table : undefined,
    p_record: params.recordId && UUID.test(params.recordId) ? params.recordId : undefined,
    p_from: params.from && DATE.test(params.from) ? params.from : undefined,
    p_to: params.to && DATE.test(params.to) ? params.to : undefined,
    p_page: page,
    p_page_size: PAGE_SIZE,
  });
  if (error) throw new Error(`audit_list: ${error.message}`);
  return {
    rows: data.map((r) => ({
      id: Number(r.id),
      at: r.at,
      table: r.table_name,
      recordId: r.record_id,
      action: r.action as AuditAction,
      category: r.category as AuditEntry["category"],
      before: (r.before as Record<string, unknown> | null) ?? null,
      after: (r.after as Record<string, unknown> | null) ?? null,
      reason: r.reason,
      staff: r.staff_id ? { id: r.staff_id, name: r.staff_name ?? "" } : null,
      recordRef: r.record_ref,
    })),
    total: data.length ? Number(data[0].total) : 0,
    page,
    pageSize: PAGE_SIZE,
  };
}
