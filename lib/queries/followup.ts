import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type {
  ContactOutcome,
  FollowUpDetail,
  FollowUpFilter,
  FollowUpRow,
  FollowUpStats,
  Page,
  StaffViewer,
  SubjectType,
} from "@/lib/queries/types";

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
      managerEscalated: r.manager_escalated,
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One follow-up for the call result screen (6.4), with what was done before; null when not there. */
export async function getFollowUp(id: string): Promise<FollowUpDetail | null> {
  await requirePermission("followup");
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data: f, error } = await supabase
    .from("follow_up_tasks")
    .select("id, subject_type, subject_id, customer_id, status, priority, unanswered_count, customer_replied_at, renewal_requested_at, assigned_to, manager_escalated_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`follow-up: ${error.message}`);
  if (!f) return null;

  const [doc, customer, phone, sent, logs, today] = await Promise.all([
    supabase.from("expiring_documents").select("kind_label, detail, expires_on").eq("subject_type", f.subject_type).eq("subject_id", f.subject_id).maybeSingle(),
    supabase.from("customers").select("id, number, full_name, whatsapp_consent").eq("id", f.customer_id).maybeSingle(),
    supabase
      .from("customer_phones")
      .select("phone")
      .eq("customer_id", f.customer_id)
      .is("archived_at", null)
      .order("is_primary", { ascending: false })
      .order("created_at")
      .limit(1)
      .maybeSingle(),
    supabase
      .from("reminders")
      .select("id", { count: "exact", head: true })
      .eq("subject_type", f.subject_type)
      .eq("subject_id", f.subject_id)
      .in("status", ["sent", "delivered", "read", "no_reply", "confirmed", "renewal_requested"]),
    supabase.from("contact_logs").select("at, kind, outcome, note, staff_id").eq("follow_up_id", f.id).order("at", { ascending: false }).limit(10),
    supabase.rpc("today_hebron"),
  ]);
  if (!doc.data || !customer.data) return null;

  const names = new Map<string, string | null>();
  for (const sid of new Set([f.assigned_to, ...(logs.data ?? []).map((l) => l.staff_id)].filter(Boolean) as string[])) {
    const { data } = await supabase.rpc("staff_name", { p_staff: sid });
    names.set(sid, (data as string | null) ?? null);
  }
  const expiresOn = doc.data.expires_on as string;
  const daysLeft = Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today.data as string}T00:00:00Z`)) / 86_400_000);
  const last = logs.data?.[0];

  return {
    id: f.id,
    customer: {
      id: customer.data.id,
      number: customer.data.number,
      name: customer.data.full_name,
      phone: phone.data?.phone ?? null,
      whatsappConsent: customer.data.whatsapp_consent,
    },
    subject: { type: f.subject_type as SubjectType, id: f.subject_id, kind: doc.data.kind_label as string, detail: (doc.data.detail as string | null) ?? null },
    expiresOn,
    daysLeft,
    status: f.status as FollowUpDetail["status"],
    priority: f.priority,
    unanswered: f.unanswered_count,
    replied: f.customer_replied_at !== null,
    renewalRequested: f.renewal_requested_at !== null,
    messagesSent: sent.count ?? 0,
    lastContact: last ? { at: last.at, outcome: last.outcome as ContactOutcome } : null,
    assignedTo: f.assigned_to ? { id: f.assigned_to, name: names.get(f.assigned_to) ?? null } : null,
    managerEscalated: f.manager_escalated_at !== null,
    history: (logs.data ?? []).map((l) => ({
      at: l.at,
      kind: l.kind,
      outcome: l.outcome as ContactOutcome,
      note: l.note,
      staff: l.staff_id ? (names.get(l.staff_id) ?? null) : null,
    })),
  };
}
