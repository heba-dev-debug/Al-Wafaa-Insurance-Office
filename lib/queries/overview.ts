import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { OverviewStats } from "@/lib/queries/types";

// «لوحة الأرقام» (B, 7.3, R-12): every number counted in the database (D-35).

type Db = {
  customers: number;
  policies: { active: number; expired: number; awaiting_renewal: number; within_2: number; within_7: number; within_30: number; renewed_month: number };
  licenses: { active: number; expired: number; within_7: number; within_30: number };
  followup: { due_today: number; escalated: number; to_manager: number; renew_requested: number };
  messages: { ready: number };
};

export async function getOverviewStats(): Promise<OverviewStats> {
  await requirePermission("reports");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("overview_stats");
  if (error) throw new Error(`overview_stats: ${error.message}`);
  const d = data as unknown as Db;
  return {
    customers: d.customers,
    policies: {
      active: d.policies.active,
      expired: d.policies.expired,
      awaitingRenewal: d.policies.awaiting_renewal,
      within2: d.policies.within_2,
      within7: d.policies.within_7,
      within30: d.policies.within_30,
      renewedMonth: d.policies.renewed_month,
    },
    licenses: { active: d.licenses.active, expired: d.licenses.expired, within7: d.licenses.within_7, within30: d.licenses.within_30 },
    followup: {
      dueToday: d.followup.due_today,
      escalated: d.followup.escalated,
      toManager: d.followup.to_manager,
      renewRequested: d.followup.renew_requested,
    },
    messages: { ready: d.messages.ready },
  };
}
