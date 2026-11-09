"use server";

import type { ActionResult } from "@/lib/actions/types";
import type { ConfirmAnswer } from "@/lib/queries/types";
import { createAdminClient } from "@/lib/supabase/admin";

// The customer's answer on /r/[token] (6.6, D-23). Public: the token is the only key, checked by
// its hash in confirm_by_token(), which answers once and puts «بدي أجدد» on today's list.

const TOKEN = /^[A-Za-z0-9_-]{40,60}$/;

export async function answerConfirmation(token: string, answer: ConfirmAnswer): Promise<ActionResult<{ answered: ConfirmAnswer }>> {
  if (!TOKEN.test(token) || (answer !== "received" && answer !== "renew")) {
    return { ok: false, error: { code: "invalid_input", message: "الرابط مش صحيح." } };
  }
  const { data, error } = await createAdminClient().rpc("confirm_by_token", { p_token: token, p_answer: answer });
  const res = data as { ok: boolean; code?: string; answered?: ConfirmAnswer } | null;
  if (error || !res) return { ok: false, error: { code: "unknown", message: "ما وصل ردّك. جرّب كمان مرة." } };
  if (!res.ok) {
    const message = res.code === "expired" ? "الرابط انتهى. تواصل مع المكتب على واتساب." : "الرابط مش صحيح.";
    return { ok: false, error: { code: "not_found", message } };
  }
  return { ok: true, data: { answered: res.answered ?? answer } };
}
