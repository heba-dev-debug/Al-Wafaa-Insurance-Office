import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { ContactOutcome, FollowUpFilter, FollowUpRow, FollowUpStats, Page, StaffViewer, SubjectType } from "@/lib/queries/types";

// Follow-up: reading (B, 6.2-6.5). The queue and its numbers come from the database (D-36).

export const FOLLOW_UP_FILTERS: FollowUpFilter[] = ["all", "expired", "no_reply", "expiring", "renew", "escalated"];
const PAGE_SIZE = 50; // D-35

/** Today's follow-up list, highest priority first. */
export async function getFollowUps(params: { filter?: FollowUpFilter; mine?: boolean; page?: number }): Promise<Page<FollowUpRow>> {
  await requirePermission("followup");
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("followup_queue", {
    p_filter: params.filter ?? "all",
    p_mine: params.mine ?? false,
    p_page: page,
    p_page_size: PAGE_SIZE,
  });
  if (error) throw new Error(`followup_queue: ${error.message}`);
  return {
    rows: data.map((r) => ({
      id: r.id,
      customer: { id: r.customer_id, number: r.customer_number, name: r.customer_name, phone: r.phone, whatsappConsent: r.whatsapp_consent },
      subject: { type: r.subject_type as SubjectType, id: r.subject_id, kind: r.kind_label, detail: r.detail },
      expiresOn: r.expires_on,
      daysLeft: r.days_left,
      status: r.status as FollowUpRow["status"],
      priority: r.priority,
      unanswered: r.unanswered,
      replied: r.replied,
      renewalRequested: r.renewal_requested,
      messagesSent: r.messages_sent,
      lastContact: r.last_contact_at ? { at: r.last_contact_at, outcome: r.last_outcome as ContactOutcome } : null,
      assignedTo: r.assigned_to ? { id: r.assigned_to, name: r.assigned_name } : null,
    })),
    total: data.length ? Number(data[0].total) : 0,
    page,
    pageSize: PAGE_SIZE,
  };
}

const EMPTY: FollowUpStats = {
  dueToday: 0, dueExpired: 0, noReply: 0, expiring: 0, renew: 0, escalated: 0, mine: 0, expiring7Policies: 0, expiring7Licenses: 0,
};

async function readStats(): Promise<FollowUpStats> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("followup_stats");
  if (error) throw new Error(`followup_stats: ${error.message}`);
  const s = data[0];
  if (!s) return EMPTY;
  return {
    dueToday: Number(s.due_today),
    dueExpired: Number(s.due_expired),
    noReply: Number(s.no_reply),
    expiring: Number(s.expiring),
    renew: Number(s.renew),
    escalated: Number(s.escalated),
    mine: Number(s.mine),
    expiring7Policies: Number(s.expiring_7_policies),
    expiring7Licenses: Number(s.expiring_7_licenses),
  };
}

/** The cards and chips on «شغل اليوم». */
export async function getFollowUpStats(): Promise<FollowUpStats> {
  await requirePermission("followup");
  return readStats();
}

/** The nav badges: today's list, and what is assigned to me. Zero without the followup permission. */
export async function getShellCounts(viewer: StaffViewer): Promise<{ today: number; assignedToMe: number }> {
  if (!viewer.permissions.includes("followup")) return { today: 0, assignedToMe: 0 };
  try {
    const s = await readStats();
    return { today: s.dueToday, assignedToMe: s.mine };
  } catch {
    // A badge never breaks the page.
    return { today: 0, assignedToMe: 0 };
  }
}
