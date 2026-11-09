import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { ReminderSettings, ReminderStep, SettingsList, SettingsListItem } from "@/lib/queries/types";

// Settings (B, 4.10, 6.8): reading. Writing is in lib/actions/settings.ts.

export const SETTINGS_LISTS: SettingsList[] = ["types", "companies", "licenses", "sources"];

/** One list, the live entries only (stopped ones included), active first, in the set order. */
export async function getSettingsList(list: SettingsList): Promise<SettingsListItem[]> {
  await requirePermission("settings");
  const supabase = await createClient();
  const order = <T extends { order: (c: string, o?: { ascending: boolean }) => T }>(q: T) =>
    q.order("is_active", { ascending: false }).order("sort_order").order("name");

  const { data, error } =
    list === "types"
      ? await order(supabase.from("insurance_types").select("id, name, group:subject, is_active").is("archived_at", null))
      : list === "companies"
        ? await order(supabase.from("insurance_companies").select("id, name, is_active").is("archived_at", null))
        : list === "licenses"
          ? await order(supabase.from("license_types").select("id, name, group:kind, is_active").is("archived_at", null))
          : await order(supabase.from("referral_sources").select("id, name, group:kind, is_active").is("archived_at", null));
  if (error) throw new Error(`settings list ${list}: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    group: "group" in r ? (r.group as string) : null,
    active: r.is_active,
  }));
}

/** The office's reminder schedule (D-21), the send time and escalation, and the last engine run (6.8). */
export async function getReminderSettings(): Promise<ReminderSettings> {
  await requirePermission("settings");
  const supabase = await createClient();
  const [schedule, office, run] = await Promise.all([
    supabase.from("reminder_schedules").select("id, steps, after_every_days, after_max_days").eq("is_default", true).maybeSingle(),
    supabase.from("office_settings").select("name, reminder_send_time, escalate_after_unanswered, manager_after_days, whatsapp").limit(1).maybeSingle(),
    supabase.from("reminder_runs").select("day, ran_at, result").order("day", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (schedule.error) throw new Error(`reminder schedule: ${schedule.error.message}`);
  if (!schedule.data) throw new Error("reminder schedule: the default schedule is missing");
  const steps = (schedule.data.steps as { key: string; offset: number; enabled?: boolean }[]).map(
    (x): ReminderStep => ({ key: x.key, offset: Number(x.offset), enabled: x.enabled !== false }),
  );
  const result = (run.data?.result ?? {}) as { reminders?: number; tasks_opened?: number };
  return {
    scheduleId: schedule.data.id,
    steps: steps.sort((a, b) => a.offset - b.offset),
    afterEvery: schedule.data.after_every_days,
    afterMax: schedule.data.after_max_days,
    afterEnabled: schedule.data.after_max_days > 0,
    sendTime: String(office.data?.reminder_send_time ?? "09:00").slice(0, 5),
    escalateAfter: office.data?.escalate_after_unanswered ?? 2,
    managerAfterDays: office.data?.manager_after_days ?? 3,
    officeName: office.data?.name ?? "مكتب الوفاء للتأمين",
    officeWhatsapp: office.data?.whatsapp ?? null,
    lastRun: run.data
      ? { day: run.data.day, ranAt: run.data.ran_at, reminders: result.reminders ?? 0, tasksOpened: result.tasks_opened ?? 0 }
      : null,
  };
}
