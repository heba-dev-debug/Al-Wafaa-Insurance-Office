import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type {
  InsuranceSubject,
  Money,
  Option,
  Page,
  PolicyDetail,
  PolicyFormData,
  PolicyRow,
  PolicySort,
  PolicyState,
  PolicyStateFilter,
} from "@/lib/queries/types";

// Policies: reading (B, 4.6-4.8). Search, filters and sorting run in the database (policy_list);
// the new-policy form reads its choices here too (4.7).

export const POLICY_STATES: PolicyStateFilter[] = [
  "active", "expiring", "expired", "awaiting_renewal", "draft", "cancelled", "renewed", "all", "live",
];
export const POLICY_SORTS: PolicySort[] = ["expires", "customer", "premium"];
const PAGE_SIZE = 50; // D-35
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const money = (amount: string, currency: string): Money => ({ amount, currency: currency as Money["currency"] });

/** One page of policies. */
export async function getPolicies(params: {
  q?: string;
  state?: PolicyStateFilter;
  typeId?: string;
  companyId?: string;
  expiresBefore?: string;
  sort?: PolicySort;
  dir?: "asc" | "desc";
  page?: number;
}): Promise<Page<PolicyRow>> {
  await requirePermission("policies");
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("policy_list", {
    p_q: params.q?.trim() || undefined,
    p_state: params.state ?? "active",
    p_type: params.typeId && UUID.test(params.typeId) ? params.typeId : undefined,
    p_company: params.companyId && UUID.test(params.companyId) ? params.companyId : undefined,
    p_expires_before: params.expiresBefore && DATE.test(params.expiresBefore) ? params.expiresBefore : undefined,
    p_sort: params.sort ?? "expires",
    p_dir: params.dir ?? "asc",
    p_page: page,
    p_page_size: PAGE_SIZE,
  });
  if (error) throw new Error(`policy_list: ${error.message}`);
  return {
    rows: data.map((r) => ({
      id: r.id,
      number: r.number,
      customer: { id: r.customer_id, number: r.customer_number, name: r.customer_name },
      type: r.type_name,
      company: r.company_name,
      subject: r.subject,
      expiresOn: r.expires_on,
      premium: money(r.premium, r.currency),
      remaining: r.remaining === null ? null : money(r.remaining, r.currency),
      state: r.state as PolicyState,
      daysLeft: r.days_left,
    })),
    total: data.length ? Number(data[0].total) : 0,
    page,
    pageSize: PAGE_SIZE,
  };
}

/** How many policies in each state, for the chips. */
export async function getPolicyStateCounts(): Promise<Partial<Record<PolicyState, number>>> {
  await requirePermission("policies");
  const supabase = await createClient();
  const { data } = await supabase.rpc("policy_state_counts");
  return Object.fromEntries((data ?? []).map((r) => [r.state, Number(r.n)]));
}

/** The insurance types and companies, for the filters and the new-policy form. */
export async function getPolicyLookups(): Promise<{ types: Option[]; companies: Option[] }> {
  await requirePermission("policies");
  const supabase = await createClient();
  const [types, companies] = await Promise.all([
    supabase.from("insurance_types").select("id, name").is("archived_at", null).order("sort_order").order("name"),
    supabase.from("insurance_companies").select("id, name").is("archived_at", null).order("sort_order").order("name"),
  ]);
  return { types: types.data ?? [], companies: companies.data ?? [] };
}

/** What the new-policy form shows for one customer (4.7), or null when the customer isn't there. */
export async function getPolicyFormData(customerId: string): Promise<PolicyFormData | null> {
  const viewer = await requirePermission("policies");
  if (!UUID.test(customerId)) return null;
  const supabase = await createClient();
  const { data: c, error } = await supabase
    .from("customers")
    .select("id, number, full_name")
    .eq("id", customerId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new Error(`policy form customer: ${error.message}`);
  if (!c) return null;

  const [vehicles, properties, types, companies, ledgers] = await Promise.all([
    supabase.from("vehicles").select("id, plate, make, model, year, chassis_no").eq("customer_id", c.id).is("archived_at", null).order("created_at"),
    supabase.from("properties").select("id, kind, address, area, description").eq("customer_id", c.id).is("archived_at", null).order("created_at"),
    supabase.from("insurance_types").select("id, name, subject").eq("is_active", true).is("archived_at", null).order("sort_order").order("name"),
    supabase.from("insurance_companies").select("id, name").eq("is_active", true).is("archived_at", null).order("sort_order").order("name"),
    // Empty without archive (RLS), and then the form hides "المرجع الورقي".
    viewer.permissions.includes("archive")
      ? supabase.from("ledgers").select("id, number, label, kind").in("kind", ["policies", "receipts"]).is("archived_at", null).order("kind").order("number", { ascending: false })
      : Promise.resolve({ data: [] as { id: string; number: number; label: string | null; kind: string }[] }),
  ]);

  return {
    customer: {
      id: c.id,
      number: c.number,
      name: c.full_name,
      vehicles: (vehicles.data ?? []).map((v) => ({ id: v.id, plate: v.plate, make: v.make, model: v.model, year: v.year, chassisNo: v.chassis_no })),
      properties: properties.data ?? [],
    },
    types: (types.data ?? []).map((t) => ({ id: t.id, name: t.name, subject: t.subject as InsuranceSubject })),
    companies: companies.data ?? [],
    ledgers: (ledgers.data ?? []).map((l) => ({ id: l.id, number: l.number, label: l.label })),
    canAddAssets: viewer.permissions.includes("customers") && viewer.role !== "followup",
  };
}

type DbDetail = {
  id: string;
  number: string;
  state: PolicyDetail["state"];
  status: PolicyDetail["status"];
  days_left: number;
  issued_on: string | null;
  starts_on: string;
  expires_on: string;
  sum_insured: string | null;
  premium: string;
  currency: string;
  cancel_reason: string | null;
  notes: string | null;
  created_at: string;
  created_by: string | null;
  responsible: string | null;
  customer: PolicyDetail["customer"];
  type: { id: string; name: string; subject: InsuranceSubject };
  company: Option;
  vehicle: PolicyDetail["vehicle"];
  property: PolicyDetail["property"];
  money: { currency: string; due: string; paid: string; remaining: string; payments: number }[] | null;
  paper_refs: { ledger_number: number; ledger_label: string | null; page: number; line: number | null; receipt_no: string | null }[];
  chain: { id: string; number: string; starts_on: string; expires_on: string; premium: string; currency: string; status: PolicyDetail["status"]; is_this: boolean }[];
};

/** One policy with everything its page shows (4.8), or null when it isn't there. */
export async function getPolicy(id: string): Promise<PolicyDetail | null> {
  await requirePermission("policies");
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("policy_detail", { p_id: id });
  if (error) throw new Error(`policy_detail: ${error.message}`);
  if (!data) return null;
  const d = data as unknown as DbDetail;
  return {
    id: d.id,
    number: d.number,
    state: d.state,
    status: d.status,
    daysLeft: d.days_left,
    issuedOn: d.issued_on,
    startsOn: d.starts_on,
    expiresOn: d.expires_on,
    sumInsured: d.sum_insured === null ? null : money(d.sum_insured, d.currency),
    premium: money(d.premium, d.currency),
    cancelReason: d.cancel_reason,
    notes: d.notes,
    createdAt: d.created_at,
    createdBy: d.created_by,
    responsible: d.responsible,
    customer: d.customer,
    type: d.type,
    company: d.company,
    vehicle: d.vehicle,
    property: d.property,
    money:
      d.money === null
        ? null
        : d.money.map((m) => ({
            due: money(m.due, m.currency),
            paid: money(m.paid, m.currency),
            remaining: money(m.remaining, m.currency),
            payments: m.payments,
          })),
    paperRefs: d.paper_refs.map((r) => ({
      ledgerNumber: r.ledger_number,
      ledgerLabel: r.ledger_label,
      page: r.page,
      line: r.line,
      receiptNo: r.receipt_no,
    })),
    chain: (d.chain ?? []).map((c) => ({
      id: c.id,
      number: c.number,
      startsOn: c.starts_on,
      expiresOn: c.expires_on,
      premium: money(c.premium, c.currency),
      status: c.status,
      isThis: c.is_this,
    })),
  };
}
