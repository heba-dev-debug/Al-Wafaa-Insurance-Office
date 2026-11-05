import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { Money, Option, Page, PolicyRow, PolicySort, PolicyState, PolicyStateFilter } from "@/lib/queries/types";

// Policies: reading (B, 4.6-4.8). Search, filters and sorting run in the database (policy_list).

export const POLICY_STATES: PolicyStateFilter[] = [
  "active", "expiring", "expired", "awaiting_renewal", "draft", "cancelled", "renewed", "all",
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
