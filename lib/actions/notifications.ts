"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/actions/types";
import { requireStaff } from "@/lib/queries/session";
import { createClient } from "@/lib/supabase/server";

// The bell 🔔 (D-48): opening the page marks one's own notifications as read.
export async function markNotificationsRead(): Promise<ActionResult<null>> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_notifications_read");
  if (error) return { ok: false, error: { code: "unknown", message: "ما قدرنا نعلّمها مقروءة." } };
  revalidatePath("/", "layout");
  return { ok: true, data: null };
}
