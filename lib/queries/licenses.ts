import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type {
  LicenseDetail,
  LicenseFormData,
  LicenseKind,
  LicenseRow,
  LicenseStateFilter,
  LicenseStats,
  Page,
  PolicyState,
} from "@/lib/queries/types";

// Licenses: reading (B, 4.9). Search, state and pages run in the database (license_list).

export const LICENSE_KINDS: LicenseKind[] = ["vehicle", "personal"];
export const LICENSE_STATES: LicenseStateFilter[] = ["all", "active", "expiring", "expired", "renewed", "cancelled"];
const PAGE_SIZE = 50; // D-35
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One page of licenses of one kind, the soonest to expire first. */
export async function getLicenses(params: { kind: LicenseKind; q?: string; state?: LicenseStateFilter; page?: number }): Promise<Page<LicenseRow>> {
  await requirePermission("licenses");
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("license_list", {
    p_kind: params.kind,
    p_q: params.q?.trim() || undefined,
    p_state: params.state ?? "all",
    p_page: page,
    p_page_size: PAGE_SIZE,
  });
  if (error) throw new Error(`license_list: ${error.message}`);
  return {
    rows: data.map((r) => ({
      id: r.id,
      customer: { id: r.customer_id, number: r.customer_number, name: r.customer_name },
      subject: r.subject,
      detail: r.detail,
      last4: r.number_last4,
      expiresOn: r.expires_on,
      policy: r.policy_id ? { id: r.policy_id, number: r.policy_number } : null,
      responsible: r.responsible,
      state: r.state as PolicyState,
      daysLeft: r.days_left,
    })),
    total: data.length ? Number(data[0].total) : 0,
    page,
    pageSize: PAGE_SIZE,
  };
}

/** The numbers above the list, and each tab's count. */
export async function getLicenseStats(kind: LicenseKind): Promise<LicenseStats> {
  await requirePermission("licenses");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("license_stats", { p_kind: kind });
  if (error) throw new Error(`license_stats: ${error.message}`);
  const s = data[0];
  return {
    active: Number(s?.active ?? 0),
    expiring: Number(s?.expiring ?? 0),
    expired: Number(s?.expired ?? 0),
    renewedThisMonth: Number(s?.renewed_this_month ?? 0),
    vehicleTotal: Number(s?.vehicle_total ?? 0),
    personalTotal: Number(s?.personal_total ?? 0),
  };
}

type DbDetail = {
  id: string;
  kind: LicenseKind;
  state: LicenseDetail["state"];
  status: LicenseDetail["status"];
  days_left: number;
  issued_on: string | null;
  expires_on: string;
  number_last4: string | null;
  cancel_reason: string | null;
  notes: string | null;
  created_at: string;
  created_by: string | null;
  responsible: string | null;
  customer: LicenseDetail["customer"];
  vehicle: LicenseDetail["vehicle"];
  policy: LicenseDetail["policy"];
  type: LicenseDetail["type"];
  category: string | null;
  chain: { id: string; issued_on: string | null; expires_on: string; status: LicenseDetail["status"]; is_this: boolean }[];
};

/** One license with its renewal chain (4.9), or null. */
export async function getLicense(kind: LicenseKind, id: string): Promise<LicenseDetail | null> {
  await requirePermission("licenses");
  if (!LICENSE_KINDS.includes(kind) || !UUID.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("license_detail", { p_kind: kind, p_id: id });
  if (error) throw new Error(`license_detail: ${error.message}`);
  if (!data) return null;
  const d = data as unknown as DbDetail;
  return {
    id: d.id,
    kind: d.kind,
    state: d.state,
    status: d.status,
    daysLeft: d.days_left,
    issuedOn: d.issued_on,
    expiresOn: d.expires_on,
    last4: d.number_last4,
    cancelReason: d.cancel_reason,
    notes: d.notes,
    createdAt: d.created_at,
    createdBy: d.created_by,
    responsible: d.responsible,
    customer: d.customer,
    vehicle: d.vehicle,
    policy: d.policy,
    type: d.type,
    category: d.category,
    chain: d.chain.map((c) => ({ id: c.id, issuedOn: c.issued_on, expiresOn: c.expires_on, status: c.status, isThis: c.is_this })),
  };
}

/** The license form's choices for one customer, or null when the customer isn't there. */
export async function getLicenseFormData(customerId: string): Promise<LicenseFormData | null> {
  const viewer = await requirePermission("licenses");
  if (!UUID.test(customerId)) return null;
  const supabase = await createClient();
  const { data: c, error } = await supabase
    .from("customers")
    .select("id, number, full_name")
    .eq("id", customerId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new Error(`license form customer: ${error.message}`);
  if (!c) return null;
  const [vehicles, policies, types] = await Promise.all([
    supabase.from("vehicles").select("id, plate, make, model, year, chassis_no").eq("customer_id", c.id).is("archived_at", null).order("created_at"),
    supabase
      .from("policies")
      .select("id, number, vehicle_id")
      .eq("customer_id", c.id)
      .not("vehicle_id", "is", null)
      .in("status", ["active", "awaiting_renewal"])
      .is("archived_at", null)
      .order("expires_on", { ascending: false }),
    supabase.from("license_types").select("id, name").eq("kind", "personal").eq("is_active", true).is("archived_at", null).order("sort_order").order("name"),
  ]);
  return {
    customer: {
      id: c.id,
      number: c.number,
      name: c.full_name,
      vehicles: (vehicles.data ?? []).map((v) => ({ id: v.id, plate: v.plate, make: v.make, model: v.model, year: v.year, chassisNo: v.chassis_no })),
    },
    policies: (policies.data ?? []).map((x) => ({ id: x.id, number: x.number, vehicleId: x.vehicle_id as string })),
    personalTypes: types.data ?? [],
    canAddAssets: viewer.permissions.includes("customers") && viewer.role !== "followup",
  };
}
