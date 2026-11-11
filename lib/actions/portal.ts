"use server";

import type { ActionResult } from "@/lib/actions/types";
import type { PortalDoc } from "@/lib/queries/types";
import { createAdminClient } from "@/lib/supabase/admin";

// «بدي أجدد» on the customer portal (9.3, D-27). Public: the portal token is the only key, checked
// by its hash in portal_renew(), which puts the document on today's list for whoever is responsible.

const TOKEN = /^[A-Za-z0-9_-]{40,60}$/;
const KINDS: PortalDoc["kind"][] = ["policy", "vehicle_license", "personal_license"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function requestRenewal(token: string, kind: PortalDoc["kind"], id: string): Promise<ActionResult<{ already: boolean }>> {
  if (!TOKEN.test(token) || !KINDS.includes(kind) || !UUID.test(id)) {
    return { ok: false, error: { code: "invalid_input", message: "الطلب مش صحيح." } };
  }
  const { data, error } = await createAdminClient().rpc("portal_renew", { p_token: token, p_kind: kind, p_id: id });
  const res = data as { ok: boolean; code?: string; already?: boolean } | null;
  if (error || !res) return { ok: false, error: { code: "unknown", message: "ما وصل طلبك. جرّب كمان مرة." } };
  if (!res.ok) {
    const message = res.code === "invalid_input" ? "هاي الوثيقة لسا بعيد انتهاؤها." : "الرابط مش شغّال. تواصل مع المكتب على واتساب.";
    return { ok: false, error: { code: res.code === "invalid_input" ? "invalid_input" : "not_found", message } };
  }
  return { ok: true, data: { already: res.already ?? false } };
}
