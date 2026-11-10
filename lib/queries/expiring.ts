import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { ConfirmAnswer, ExpiringFilter, ExpiringRow, ExpiringStats, Page, SubjectType } from "@/lib/queries/types";

// «الوثائق والرخص اللي قرّبت تنتهي» (B, 7.4, R-12): policies and licenses together.

export const EXPIRING_FILTERS: ExpiringFilter[] = ["soon", "expired", "unconfirmed", "needs_call", "renewed"];
export const EXPIRING_WINDOWS = [7, 14, 30] as const;
const PAGE_SIZE = 50; // D-35

export async function getExpiring(params: { filter: ExpiringFilter; days: number; page?: number }): Promise<Page<ExpiringRow>> {
  await requirePermission("policies");
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("expiring_board", {
    p_filter: params.filter,
    p_days: params.days,
    p_page: page,
    p_page_size: PAGE_SIZE,
  });
  if (error) throw new Error(`expiring_board: ${error.message}`);
  return {
    rows: data.map((r) => ({
      subject: { type: r.subject_type as SubjectType, id: r.subject_id, kind: r.kind_label, detail: r.detail },
      customer: { id: r.customer_id, name: r.customer_name },
      expiresOn: r.expires_on,
      daysLeft: r.days_left,
      status: r.status,
      answer: (r.answer as ConfirmAnswer | null) ?? null,
      messagesSent: r.messages_sent,
      replied: r.replied,
      task: r.task_id ? { id: r.task_id, status: r.task_status } : null,
      renewal: r.renewed_on ? { on: r.renewed_on, newExpiresOn: r.new_expires_on } : null,
    })),
    total: data.length ? Number(data[0].total) : 0,
    page,
    pageSize: PAGE_SIZE,
  };
}

export async function getExpiringStats(days: number): Promise<ExpiringStats> {
  await requirePermission("policies");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("expiring_board_stats", { p_days: days });
  if (error) throw new Error(`expiring_board_stats: ${error.message}`);
  const s = data[0];
  return {
    soon: Number(s?.soon ?? 0),
    expired: Number(s?.expired ?? 0),
    unconfirmed: Number(s?.unconfirmed ?? 0),
    needs_call: Number(s?.needs_call ?? 0),
    renewed: Number(s?.renewed ?? 0),
  };
}
