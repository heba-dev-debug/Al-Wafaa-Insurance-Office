"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/actions/types";
import { formatDate } from "@/lib/format";
import { PERMISSIONS, ROLES } from "@/lib/permissions";
import { requirePermission } from "@/lib/queries/session";
import type { StaffInput, StaffInvite } from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";

// Staff and permissions (A, 3.5, D-25): writing. The database decides who may (staff RLS:
// only a manager touches a manager, nobody but a manager edits their own row) and keeps at
// least one active manager; this checks the input and turns its answers into ActionResults.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (message: string, field?: string) => ({ ok: false as const, error: { code: "invalid_input" as const, message, field } });
const forbidden = { ok: false as const, error: { code: "forbidden" as const, message: "ما عندك صلاحية على هالموظف." } };

function checkInput(input: StaffInput) {
  const username = input.username?.trim().toLowerCase() ?? "";
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return { error: bad("اسم المستخدم: 3 لـ 32 حرف إنجليزي أو رقم أو . - _", "username") };
  }
  const name = input.name?.trim() ?? "";
  if (name.length < 2 || name.length > 100) return { error: bad("اكتبي الاسم.", "name") };
  if (input.phone && !/^\+[1-9]\d{7,14}$/.test(input.phone)) return { error: bad("رقم الموبايل مش مفهوم.", "phone") };
  if (!ROLES.includes(input.role)) return { error: bad("اختاري الدور.", "role") };
  if (!["anywhere", "office_only"].includes(input.access)) return { error: bad("اختاري من وين بيفوت.", "access") };
  const extra = [...new Set(input.extraPermissions ?? [])];
  const revoked = [...new Set(input.revokedPermissions ?? [])];
  if (![...extra, ...revoked].every((p) => PERMISSIONS.includes(p))) return { error: bad("في صلاحية مش معروفة.") };
  return {
    row: {
      username,
      name,
      phone: input.phone || null,
      role: input.role,
      extra_permissions: extra,
      revoked_permissions: revoked,
      access: input.access,
    },
  };
}

function fromDb(error: { code?: string; message: string }) {
  if (error.message.includes("staff_username_key")) return bad("اسم المستخدم هاد مستعمل. اختاري غيره.", "username");
  if (error.message.includes("last active manager")) return bad("لازم يضل مدير عام واحد شغّال على الأقل.", "role");
  if (error.code === "42501" || error.message === "forbidden") return forbidden;
  if (error.message === "account_disabled") return bad("الحساب موقوف. رجّعيه أول، وبعدين ابعتي الرابط.");
  return { ok: false as const, error: { code: "unknown" as const, message: "ما انحفظ. جرّبي كمان مرة." } };
}

/** The link and the WhatsApp message that carries it (wa.me opens WhatsApp with the text ready, D-22). */
async function inviteFor(staffId: string, kind: "activate" | "reset" = "activate"): Promise<ActionResult<StaffInvite>> {
  const supabase = await createClient();
  const { data: token, error } =
    kind === "reset"
      ? await supabase.rpc("create_password_reset", { p_staff: staffId })
      : await supabase.rpc("create_staff_invite", { p_staff: staffId });
  if (error || !token) {
    if (error?.message === "invalid_input")
      return bad(kind === "reset" ? "هالحساب لسا ما انفعّل. ابعتي رابط تفعيل بداله." : "هالحساب مفعّل من قبل، فما بيحتاج رابط.");
    return error ? fromDb(error) : fromDb({ message: "" });
  }
  const { data: person } = await supabase.from("staff").select("name, phone").eq("id", staffId).single();

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  const link = `${proto}://${host}/activate/${token}`;
  const expiresAt = new Date(Date.now() + (kind === "reset" ? 24 : 48) * 3600_000).toISOString();
  const whatsappText = [
    `مرحبا ${person?.name ?? ""}،`,
    kind === "reset"
      ? "هاد رابط لكلمة سر جديدة لحسابك على نظام مكتب الوفاء للتأمين. افتح الرابط واختار كلمة السر الجديدة بنفسك:"
      : "هاد رابط تفعيل حسابك على نظام مكتب الوفاء للتأمين. افتح الرابط واختار كلمة السر بنفسك:",
    link,
    `الرابط بيشتغل مرة وحدة، لحد ${formatDate(expiresAt, "datetime")}.`,
  ].join("\n");
  const digits = person?.phone?.replace(/\D/g, "");
  return {
    ok: true,
    data: {
      staffId,
      kind,
      link,
      expiresAt,
      whatsappText,
      whatsappUrl: digits ? `https://wa.me/${digits}?text=${encodeURIComponent(whatsappText)}` : null,
    },
  };
}

/** «إضافة موظف» (D-25): the staff row, then the activation link to send on WhatsApp. */
export async function inviteStaff(input: StaffInput): Promise<ActionResult<StaffInvite>> {
  await requirePermission("staff");
  const checked = checkInput(input);
  if (checked.error) return checked.error;
  const supabase = await createClient();
  const { data, error } = await supabase.from("staff").insert(checked.row).select("id").single();
  if (error) return fromDb(error);
  revalidatePath("/staff");
  return inviteFor(data.id);
}

/** A fresh link for someone who hasn't activated yet; the old one stops working. */
export async function resendInvite(staffId: string): Promise<ActionResult<StaffInvite>> {
  await requirePermission("staff");
  if (!UUID.test(staffId)) return forbidden;
  const result = await inviteFor(staffId);
  revalidatePath("/staff");
  return result;
}

/**
 * «رابط كلمة سر جديدة» (D-25): for someone who forgot their password. Same link page as the
 * activation; works once for 24 hours; their old sessions end when it's used.
 */
export async function sendPasswordReset(staffId: string): Promise<ActionResult<StaffInvite>> {
  await requirePermission("staff");
  if (!UUID.test(staffId)) return forbidden;
  const result = await inviteFor(staffId, "reset");
  revalidatePath(`/staff/${staffId}`);
  return result;
}

/** Edit a staff member: name, phone, role, extra and removed permissions, where they sign in from. */
export async function updateStaff(staffId: string, input: StaffInput): Promise<ActionResult<{ id: string }>> {
  await requirePermission("staff");
  if (!UUID.test(staffId)) return forbidden;
  const checked = checkInput(input);
  if (checked.error) return checked.error;
  const supabase = await createClient();
  const { data, error } = await supabase.from("staff").update(checked.row).eq("id", staffId).select("id");
  if (error) return fromDb(error);
  // RLS hides a row you may not edit: nothing updated means not allowed.
  if (!data?.length) return forbidden;
  revalidatePath("/staff");
  return { ok: true, data: { id: staffId } };
}

/**
 * Switch an account off (D-25: at once, their work stays under their name) or back on.
 * The reason is required either way and goes to the audit log.
 */
export async function setStaffActive(staffId: string, active: boolean, reason: string): Promise<ActionResult<null>> {
  await requirePermission("staff");
  if (!UUID.test(staffId)) return forbidden;
  if (reason.trim().length < 3) return bad("اكتبي السبب.", "reason");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_staff_active", { p_staff: staffId, p_active: active, p_reason: reason.trim() });
  if (error) {
    if (error.message === "invalid_input" && error.details?.includes("yourself")) return bad("ما بتقدري توقفي حسابك إنتِ.");
    return fromDb(error);
  }
  revalidatePath("/staff");
  return { ok: true, data: null };
}
