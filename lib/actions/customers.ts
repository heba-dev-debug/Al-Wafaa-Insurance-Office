"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/actions/types";
import { requirePermission } from "@/lib/queries/session";
import type { CustomerInput, SimilarCustomer } from "@/lib/queries/types";
import { siteUrl } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";

// Customers: writing (B, 4.2). The database decides and checks everything (save_customer, D-36);
// this turns its answer into an ActionResult.

type Saved = { id: string; number: string };

type DbSimilar = { id: string; number: string; full_name: string; area: string | null; phone: string | null; reason: SimilarCustomer["reason"] };
type DbResult =
  | { ok: true; id: string; number: string }
  | { ok: false; code: string; field?: string; message?: string; similar?: DbSimilar[] };

const toSimilar = (s: DbSimilar): SimilarCustomer => ({
  id: s.id,
  number: s.number,
  name: s.full_name,
  area: s.area,
  phone: s.phone,
  reason: s.reason,
});

function toPayload(input: CustomerInput, id?: string) {
  return {
    id,
    full_name: input.fullName,
    email: input.email ?? null,
    area: input.area ?? null,
    address: input.address ?? null,
    referral_source_id: input.referralSourceId || null,
    notes: input.notes ?? null,
    whatsapp_consent: input.whatsappConsent,
    phones: input.phones.filter((p) => p.phone.trim()).map((p) => ({ phone: p.phone, label: p.label ?? null })),
    identity: input.identity?.number.trim() ? input.identity : null,
  };
}

async function save(input: CustomerInput, confirmNew: boolean, id?: string): Promise<ActionResult<Saved>> {
  const viewer = await requirePermission("customers");
  if (viewer.role === "followup") {
    return { ok: false, error: { code: "forbidden", message: "ما عندك صلاحية تضيف أو تعدّل عملاء." } };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_customer", { p: toPayload(input, id), p_confirm_new: confirmNew });
  if (error) {
    return { ok: false, error: { code: "unknown", message: "ما انحفظ العميل. ممكن يزبط من المحاولة الثانية." } };
  }
  const res = data as DbResult;
  if (res.ok) {
    revalidatePath("/customers");
    revalidatePath(`/customers/${res.id}`);
    return { ok: true, data: { id: res.id, number: res.number } };
  }
  if (res.code === "duplicate_customer") {
    return {
      ok: false,
      error: { code: "duplicate_customer", message: "في عميل مشابه، وبدها قرار قبل الحفظ.", similar: (res.similar ?? []).map(toSimilar) },
    };
  }
  const code = (["invalid_input", "invalid_phone", "forbidden", "not_found"] as const).find((c) => c === res.code) ?? "unknown";
  return { ok: false, error: { code, message: res.message ?? "ما انحفظ العميل.", field: res.field } };
}

/** A new customer. Returns duplicate_customer with the similar ones unless confirmNew (R-2). */
export async function createCustomer(input: CustomerInput, { confirmNew = false } = {}): Promise<ActionResult<Saved>> {
  return save(input, confirmNew);
}

/** Change a customer's details and phones. An empty identity number keeps the saved one. */
export async function updateCustomer(id: string, input: CustomerInput, { confirmNew = false } = {}): Promise<ActionResult<Saved>> {
  return save(input, confirmNew, id);
}

/** For the "في عميل مشابه" box while typing (4.2). */
export async function checkSimilarCustomers(params: {
  name?: string;
  phones?: string[];
  nationalId?: string;
  excludeId?: string;
}): Promise<SimilarCustomer[]> {
  await requirePermission("customers");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("find_similar_customers", {
    p_name: params.name?.trim() || undefined,
    p_phones: (params.phones ?? []).filter(Boolean),
    p_identity: params.nationalId?.trim() || undefined,
    p_exclude: params.excludeId,
  });
  if (error) return [];
  return (data as DbSimilar[]).map(toSimilar);
}

/**
 * The full identity number, for staff with the sensitive permission (D-28). The database logs
 * every call, refused ones too, and the screen hides the number again after 30 seconds.
 */
export async function revealIdentity(customerId: string): Promise<ActionResult<{ number: string }>> {
  await requirePermission("customers");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reveal_identity", { p_customer: customerId });
  if (error) return { ok: false, error: { code: "unknown", message: "ما قدرنا نفتح الرقم." } };
  const res = data as { ok: boolean; number?: string; code?: string };
  if (res.ok && res.number) return { ok: true, data: { number: res.number } };
  if (res.code === "not_found") return { ok: false, error: { code: "not_found", message: "ما في رقم هوية محفوظ." } };
  return { ok: false, error: { code: "forbidden", message: "إظهار الرقم بيحتاج صلاحية «البيانات الحساسة»." } };
}

/** Archive a customer with a reason (D-16). Nothing is deleted; the audit log keeps it all. */
export async function archiveCustomer(customerId: string, reason: string): Promise<ActionResult<null>> {
  const viewer = await requirePermission("customers");
  if (viewer.role === "followup") {
    return { ok: false, error: { code: "forbidden", message: "ما عندك صلاحية تأرشف عملاء." } };
  }
  if (!reason.trim()) return { ok: false, error: { code: "invalid_input", message: "السبب لازم ينكتب.", field: "reason" } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("archive_record", { p_table: "public.customers", p_id: customerId, p_reason: reason.trim() });
  if (error || data !== true) {
    return { ok: false, error: { code: "not_found", message: "ما انأرشف: ممكن يكون مؤرشف من قبل أو انحذف من القائمة." } };
  }
  revalidatePath("/customers");
  return { ok: true, data: null };
}

type PortalSent = { ok: true; phone: string; text: string; token: string } | { ok: false; code: string; message?: string };

/**
 * «ابعت رابط البوابة» (9.1, D-27): a new link (the old one stops), and the wa.me link with the
 * text ready. The token comes back once, only inside the message; the database keeps its hash.
 */
export async function sendPortalLink(customerId: string): Promise<ActionResult<{ url: string }>> {
  await requirePermission("customers");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_portal_link", { p_customer: customerId });
  const res = data as PortalSent | null;
  if (error || !res) return { ok: false, error: { code: "unknown", message: "ما قدرنا نعمل الرابط. جرّبي كمان مرة." } };
  if (!res.ok) {
    const code = (["forbidden", "not_found", "invalid_phone"] as const).find((c) => c === res.code) ?? "unknown";
    return { ok: false, error: { code, message: res.message ?? "ما قدرنا نعمل الرابط." } };
  }
  const text = [res.text, `${await siteUrl()}/c/${res.token}`].join("\n");
  revalidatePath(`/customers/${customerId}`);
  return { ok: true, data: { url: `https://wa.me/${res.phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}` } };
}

/** Stop the customer's link (the manager only, D-27). */
export async function revokePortalLink(customerId: string): Promise<ActionResult<null>> {
  await requirePermission("customers");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("revoke_portal_link", { p_customer: customerId });
  const res = data as { ok: boolean; code?: string; message?: string } | null;
  if (error || !res?.ok) return { ok: false, error: { code: "forbidden", message: res?.message ?? "ما انلغى. جرّبي كمان مرة." } };
  revalidatePath(`/customers/${customerId}`);
  return { ok: true, data: null };
}

/**
 * Merge a duplicate into the customer we keep (4.4, D-16, the manager only). Everything moves,
 * money included with its amounts untouched (#47), and the duplicate is archived.
 */
export async function mergeCustomers(keepId: string, mergeId: string, reason: string): Promise<ActionResult<{ id: string }>> {
  const viewer = await requirePermission("customers");
  if (viewer.role !== "owner") return { ok: false, error: { code: "forbidden", message: "الدمج للمدير بس." } };
  if (!reason.trim()) return { ok: false, error: { code: "invalid_input", message: "السبب لازم ينكتب.", field: "reason" } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("merge_customers", { p_keep: keepId, p_merge: mergeId, p_reason: reason.trim() });
  const res = data as { ok: boolean; code?: string; message?: string; field?: string } | null;
  if (error || !res) return { ok: false, error: { code: "unknown", message: "ما انعمل الدمج. جرّبي كمان مرة." } };
  if (!res.ok) {
    const code = (["forbidden", "not_found", "invalid_input"] as const).find((c) => c === res.code) ?? "unknown";
    return { ok: false, error: { code, message: res.message ?? "ما انعمل الدمج.", field: res.field } };
  }
  revalidatePath("/customers");
  revalidatePath(`/customers/${keepId}`);
  revalidatePath(`/customers/${mergeId}`);
  return { ok: true, data: { id: keepId } };
}
