"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/actions/types";
import { requirePermission } from "@/lib/queries/session";
import type { ReminderSettingsInput, SettingsList } from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";

// The lists in settings (B, 4.10): add, rename, and stop or start again. Never deleted: a stopped
// entry stays on old records but isn't offered for new ones. RLS decides who may (settings).

const TABLE = {
  types: "insurance_types",
  companies: "insurance_companies",
  licenses: "license_types",
  sources: "referral_sources",
} as const;

// The column `group` is saved in, and what it may be.
const GROUP: Record<SettingsList, { column: "subject" | "kind"; values: string[] } | null> = {
  types: { column: "subject", values: ["vehicle", "property", "none"] },
  companies: null,
  licenses: { column: "kind", values: ["vehicle", "personal"] },
  sources: { column: "kind", values: ["person", "ad", "customer", "other"] },
};

// What already points at an entry; while anything does, its group can't change (a vehicle type
// with vehicle policies can't become a property type).
const USED_BY: Partial<Record<SettingsList, { table: "policies" | "personal_licenses"; column: string }[]>> = {
  types: [{ table: "policies", column: "type_id" }],
  // Vehicle licenses have no type column; only personal ones point at a license type.
  licenses: [{ table: "personal_licenses", column: "type_id" }],
};

type Fail = { ok: false; error: { code: "invalid_input" | "forbidden" | "not_found" | "unknown"; message: string; field?: string } };
const fail = (code: Fail["error"]["code"], message: string, field?: string): Fail => ({ ok: false, error: { code, message, field } });

export type ListItemInput = { name: string; group?: string | null };

/** Add an entry (no id) or rename it / change its group (with id). */
export async function saveListItem(list: SettingsList, input: ListItemInput, id?: string): Promise<ActionResult<{ id: string }>> {
  await requirePermission("settings");
  if (!(list in TABLE)) return fail("invalid_input", "القائمة مش معروفة.");
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < (list === "sources" ? 1 : 2) || name.length > 80) return fail("invalid_input", "الاسم لازم ينكتب (لحد 80 حرف).", "name");

  const group = GROUP[list];
  const row: Record<string, string> = { name };
  if (group) {
    const value = input.group ?? "";
    if (!group.values.includes(value)) return fail("invalid_input", "اختاري النوع.", "group");
    row[group.column] = value;
  }

  const supabase = await createClient();

  if (id && group && USED_BY[list]) {
    const { data: current } = await supabase.from(TABLE[list]).select(`id, ${group.column}`).eq("id", id).maybeSingle();
    if (!current) return fail("not_found", "هاد العنصر مش موجود.");
    if ((current as unknown as Record<string, unknown>)[group.column] !== row[group.column]) {
      for (const u of USED_BY[list]!) {
        const { count } = await supabase.from(u.table).select("id", { count: "exact", head: true }).eq(u.column, id);
        if (count) return fail("invalid_input", "في سجلات على هاد النوع، فما بيتغيّر تصنيفه. ضيفي نوع جديد ووقّفي هاد.", "group");
      }
    }
  }

  const query = id
    ? supabase.from(TABLE[list]).update(row as never).eq("id", id).is("archived_at", null).select("id").single()
    : supabase.from(TABLE[list]).insert(row as never).select("id").single();
  const { data, error } = await query;
  if (error) {
    if (error.code === "23505") return fail("invalid_input", "في واحد بنفس الاسم بالقائمة.", "name");
    if (error.code === "42501") return fail("forbidden", "ما عندك صلاحية تعدّل الإعدادات.");
    if (error.code === "PGRST116") return fail("not_found", "هاد العنصر مش موجود.");
    return fail("unknown", "ما انحفظ. ممكن يزبط من المحاولة الثانية.");
  }
  revalidatePath("/settings");
  return { ok: true, data: { id: (data as { id: string }).id } };
}

/** Stop an entry (it stays on old records) or start it again. */
export async function setListItemActive(list: SettingsList, id: string, active: boolean): Promise<ActionResult<null>> {
  await requirePermission("settings");
  if (!(list in TABLE)) return fail("invalid_input", "القائمة مش معروفة.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(TABLE[list])
    .update({ is_active: active })
    .eq("id", id)
    .is("archived_at", null)
    .select("id");
  if (error) {
    if (error.code === "23505") return fail("invalid_input", "في واحد شغّال بنفس الاسم.");
    return fail("unknown", "ما انحفظ. ممكن يزبط من المحاولة الثانية.");
  }
  if (!data?.length) return fail("not_found", "هاد العنصر مش موجود، أو ما عندك صلاحية.");
  revalidatePath("/settings");
  return { ok: true, data: null };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * The reminder settings (6.8, D-21): which steps are on, the messages after expiry, the send
 * time, escalation after how many unanswered messages, and the office's WhatsApp number (the
 * «تواصل مع المكتب» button on the customer's page). RLS decides who may (settings).
 */
export async function saveReminderSettings(input: ReminderSettingsInput): Promise<ActionResult<null>> {
  await requirePermission("settings");
  if (!TIME.test(input.sendTime)) return fail("invalid_input", "وقت الإرسال مش صحيح.", "sendTime");
  if (!Number.isInteger(input.escalateAfter) || input.escalateAfter < 1 || input.escalateAfter > 10) {
    return fail("invalid_input", "التحويل بعد 1 لـ 10 رسائل.", "escalateAfter");
  }
  if (input.afterEnabled) {
    if (!Number.isInteger(input.afterEvery) || input.afterEvery < 1 || input.afterEvery > 30) {
      return fail("invalid_input", "كل كم يوم: من 1 لـ 30.", "afterEvery");
    }
    if (!Number.isInteger(input.afterMax) || input.afterMax < 1 || input.afterMax > 90) {
      return fail("invalid_input", "لمدة كم يوم: من 1 لـ 90.", "afterMax");
    }
  }
  if (!Number.isInteger(input.managerAfterDays) || input.managerAfterDays < 1 || input.managerAfterDays > 30) {
    return fail("invalid_input", "التحويل للمدير بعد 1 لـ 30 يوم.", "managerAfterDays");
  }
  const whatsapp = input.officeWhatsapp?.trim() || null;
  if (whatsapp && !E164.test(whatsapp)) return fail("invalid_input", "رقم واتساب المكتب مش صحيح.", "officeWhatsapp");

  const supabase = await createClient();
  const { data: schedule } = await supabase.from("reminder_schedules").select("id, steps").eq("is_default", true).maybeSingle();
  if (!schedule) return fail("not_found", "جدول التنبيه الأساسي مش موجود.");
  // Only "on/off" changes; the steps' days stay the schedule's own.
  const on = new Map(input.steps.map((x) => [x.key, x.enabled]));
  const steps = (schedule.steps as { key: string; offset: number; enabled?: boolean }[]).map((x) => ({
    key: x.key,
    offset: x.offset,
    enabled: on.has(x.key) ? Boolean(on.get(x.key)) : x.enabled !== false,
  }));

  const a = await supabase
    .from("reminder_schedules")
    .update({ steps, after_every_days: input.afterEnabled ? input.afterEvery : 3, after_max_days: input.afterEnabled ? input.afterMax : 0 })
    .eq("id", schedule.id)
    .select("id");
  if (a.error || !a.data?.length) return fail("forbidden", "ما انحفظت المواعيد: بدها صلاحية الإعدادات.");

  const { data: office } = await supabase.from("office_settings").select("id").limit(1).maybeSingle();
  if (!office) return fail("not_found", "إعدادات المكتب مش موجودة.");
  const b = await supabase
    .from("office_settings")
    .update({
      reminder_send_time: input.sendTime,
      escalate_after_unanswered: input.escalateAfter,
      manager_after_days: input.managerAfterDays,
      whatsapp,
    })
    .eq("id", office.id)
    .select("id");
  if (b.error || !b.data?.length) return fail("unknown", "ما انحفظت إعدادات المكتب. جرّبي كمان مرة.");

  revalidatePath("/settings");
  return { ok: true, data: null };
}
