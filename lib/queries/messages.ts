import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { ConfirmAnswer, MessageFilter, MessageRow, MessageStats, Page } from "@/lib/queries/types";

// «التنبيهات والرسائل» (B, 6.7): the reminders of the last 7 days and what became of them.

export const MESSAGE_FILTERS: MessageFilter[] = ["all", "ready", "sent", "no_reply", "renew", "escalated"];
const PAGE_SIZE = 50; // D-35
export const MESSAGE_DAYS = 7;

export async function getMessages(params: { filter?: MessageFilter; q?: string; page?: number }): Promise<Page<MessageRow>> {
  await requirePermission("followup");
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("message_list", {
    p_filter: params.filter ?? "all",
    p_q: params.q?.trim() || undefined,
    p_days: MESSAGE_DAYS,
    p_page: page,
    p_page_size: PAGE_SIZE,
  });
  if (error) throw new Error(`message_list: ${error.message}`);
  return {
    rows: data.map((r) => ({
      id: r.id,
      scheduledFor: r.scheduled_for,
      sentAt: r.sent_at,
      step: r.step_key,
      status: r.status,
      customer: { id: r.customer_id, name: r.customer_name },
      document: { kind: r.kind_label, detail: r.detail, expiresOn: r.expires_on },
      answer: (r.answer as ConfirmAnswer | null) ?? null,
      task: { id: r.follow_up_id, status: r.task_status, replied: r.task_replied, assignedName: r.assigned_name },
    })),
    total: data.length ? Number(data[0].total) : 0,
    page,
    pageSize: PAGE_SIZE,
  };
}

export async function getMessageStats(): Promise<MessageStats> {
  await requirePermission("followup");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("message_stats", { p_days: MESSAGE_DAYS });
  if (error) throw new Error(`message_stats: ${error.message}`);
  const s = data[0];
  return {
    sent: Number(s?.sent ?? 0),
    ready: Number(s?.ready ?? 0),
    answered: Number(s?.answered ?? 0),
    renew: Number(s?.renew ?? 0),
    escalated: Number(s?.escalated ?? 0),
  };
}

/** What a reminder looks like for the customer: the real template, on a made-up example. */
export async function getMessageExample(): Promise<string> {
  await requirePermission("followup");
  const supabase = await createClient();
  const expires = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const { data } = await supabase.rpc("reminder_text", {
    p_name: "محمد عودة",
    p_title: "بوليصة سيارة شامل رقم TK-2026-90411",
    p_expires: expires,
    p_day: today,
    p_office: "مكتب الوفاء للتأمين",
  });
  return `${data ?? ""}\n\nللتأكيد أو طلب التجديد:\nhttps://…/r/…`;
}
