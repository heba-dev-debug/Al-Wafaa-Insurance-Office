import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { SettingsList, SettingsListItem } from "@/lib/queries/types";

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
