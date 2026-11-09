"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import type { ActionErrorCode, ActionResult } from "@/lib/actions/types";
import { requirePermission } from "@/lib/queries/session";
import type { ContactResultInput } from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";

// Follow-up: writing (B, 6.3-6.5). The database logs and decides (start_whatsapp,
// mark_whatsapp_sent; D-36); this builds the wa.me link the browser opens (D-22).

type Started = { ok: true; attempt_id: string; phone: string; text: string | null; token: string | null } | { ok: false; code: string; message?: string };
const CODES: ActionErrorCode[] = ["invalid_input", "invalid_phone", "forbidden", "not_found"];

// The site's own address, for the confirmation link /r/[token] (D-23).
async function siteUrl(): Promise<string> {
  const fixed = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (fixed) return fixed.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * «رسالة» or «مكالمة» on a follow-up (6.3): logs the attempt and returns the wa.me link. A message
 * comes ready with the reminder text and a confirmation link; a call opens the chat, where the
 * staff member presses the call icon.
 */
export async function startWhatsapp(followUpId: string, kind: "message" | "call"): Promise<ActionResult<{ url: string; attemptId: string }>> {
  await requirePermission("followup");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_whatsapp", { p_follow_up: followUpId, p_kind: kind });
  if (error) return { ok: false, error: { code: "unknown", message: "ما قدرنا نفتح واتساب. جرّبي كمان مرة." } };
  const res = data as Started;
  if (!res.ok) {
    const code = CODES.find((c) => c === res.code) ?? "unknown";
    return { ok: false, error: { code, message: res.message ?? "ما قدرنا نفتح واتساب." } };
  }
  const digits = res.phone.replace(/\D/g, "");
  let url = `https://wa.me/${digits}`;
  if (kind === "message" && res.text) {
    const link = res.token ? `\n\nللتأكيد أو طلب التجديد:\n${await siteUrl()}/r/${res.token}` : "";
    url += `?text=${encodeURIComponent(res.text + link)}`;
  }
  revalidatePath("/today");
  return { ok: true, data: { url, attemptId: res.attempt_id } };
}

/** «انبعتت»: the message went out; its reminder counts as sent (6.1, 6.5). */
export async function markWhatsappSent(attemptId: string): Promise<ActionResult<null>> {
  await requirePermission("followup");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_whatsapp_sent", { p_attempt: attemptId });
  const res = data as { ok: boolean; code?: string; message?: string } | null;
  if (error || !res?.ok) return { ok: false, error: { code: "unknown", message: res?.message ?? "ما انحفظ. جرّبي كمان مرة." } };
  revalidatePath("/today");
  return { ok: true, data: null };
}

/** Save what happened on a call or message (6.4); the database moves the follow-up on. */
export async function saveContactResult(input: ContactResultInput): Promise<ActionResult<{ status: string }>> {
  await requirePermission("followup");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_contact_result", {
    p: {
      follow_up_id: input.followUpId,
      outcome: input.outcome,
      next_step: input.nextStep,
      next_on: input.nextOn || null,
      note: input.note?.trim() || null,
      kind: input.kind ?? "whatsapp_call",
    },
  });
  if (error) return { ok: false, error: { code: "unknown", message: "ما انحفظت النتيجة. جرّبي كمان مرة." } };
  const res = data as { ok: true; status: string } | { ok: false; code: string; field?: string; message?: string };
  if (!res.ok) {
    const code = CODES.find((c) => c === res.code) ?? "unknown";
    return { ok: false, error: { code, message: res.message ?? "ما انحفظت النتيجة.", field: res.field } };
  }
  revalidatePath("/today");
  revalidatePath(`/today/${input.followUpId}`);
  return { ok: true, data: { status: res.status } };
}
