import "server-only";

import { requireStaff } from "@/lib/queries/session";
import type { StaffNotification } from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";

// The bell 🔔 (D-48): each morning's summary, kept for 30 days, only one's own (RLS).

export async function getMyNotifications(): Promise<StaffNotification[]> {
  await requireStaff();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_notifications");
  if (error) throw new Error(`my_notifications: ${error.message}`);
  return (data ?? []).map((n) => ({
    id: n.id,
    forDay: n.for_day,
    title: n.title,
    // Only this site's own pages.
    lines: ((n.lines ?? []) as { text: string; url: string }[]).map((l) => ({
      text: String(l.text),
      url: typeof l.url === "string" && l.url.startsWith("/") && !l.url.startsWith("//") ? l.url : "/today",
    })),
    read: n.read_at !== null,
  }));
}

/** The number on the bell. Never breaks the page. */
export async function getUnreadCount(): Promise<number> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.rpc("notifications_unread");
    return data ?? 0;
  } catch {
    return 0;
  }
}
