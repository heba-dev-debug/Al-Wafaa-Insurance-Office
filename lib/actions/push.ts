"use server";

import type { ActionResult } from "@/lib/actions/types";
import { requireStaff } from "@/lib/queries/session";
import { siteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { pushKeys, sendPush } from "@/lib/webpush";

// Notifications on this device (D-48): turn on, turn off, and a test message right away.

type Fail = { ok: false; error: { code: "invalid_input" | "forbidden" | "unknown"; message: string } };
const fail = (code: Fail["error"]["code"], message: string): Fail => ({ ok: false, error: { code, message } });

const B64URL = /^[A-Za-z0-9_-]+$/;

export async function subscribePush(input: { endpoint: string; p256dh: string; auth: string; device?: string }): Promise<ActionResult<null>> {
  await requireStaff();
  if (!/^https:\/\//.test(input.endpoint) || input.endpoint.length > 1000 || !B64URL.test(input.p256dh) || !B64URL.test(input.auth)) {
    return fail("invalid_input", "الجهاز رجّع معلومات مش مفهومة. جرّبي مرة ثانية.");
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("push_subscribe", {
    p_endpoint: input.endpoint,
    p_p256dh: input.p256dh,
    p_auth: input.auth,
    p_device: input.device?.slice(0, 200),
  });
  if (error) return fail("unknown", "ما قدرنا نفعّل الإشعارات. جرّبي مرة ثانية.");
  return { ok: true, data: null };
}

export async function unsubscribePush(endpoint: string): Promise<ActionResult<null>> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.rpc("push_unsubscribe", { p_endpoint: endpoint });
  if (error) return fail("unknown", "ما قدرنا نوقّف الإشعارات. جرّبي مرة ثانية.");
  return { ok: true, data: null };
}

/** A test message to every device of the signed-in staff member, now. */
export async function testPush(): Promise<ActionResult<{ sent: number; failed: number }>> {
  const viewer = await requireStaff();
  const keys = pushKeys(await siteUrl());
  if (!keys) return fail("unknown", "الإشعارات لسا مش مجهّزة على السيرفر.");
  // The keys are never readable by staff (RLS): the server reads this person's devices only.
  const db = createAdminClient();
  const { data, error } = await db
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("staff_id", viewer.staffId)
    .is("archived_at", null);
  if (error) return fail("unknown", "ما قدرنا نقرأ أجهزتك.");
  let sent = 0;
  let failed = 0;
  for (const s of data ?? []) {
    const out = await sendPush(s, { title: "مكتب الوفاء", body: "الإشعارات شغّالة على هالجهاز ✓", url: "/account", tag: "test" }, keys);
    await db.rpc("push_result", { p_id: s.id, p_ok: out.ok, p_gone: out.gone, p_error: out.error });
    if (out.ok) sent++;
    else failed++;
  }
  if (sent === 0 && failed === 0) return fail("invalid_input", "ما في جهاز مفعّل. فعّلي الإشعارات أول.");
  return { ok: true, data: { sent, failed } };
}
