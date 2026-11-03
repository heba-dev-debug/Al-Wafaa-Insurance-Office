import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type { CustomerFilter, CustomerRow, CustomerSort, Page } from "@/lib/queries/types";

// Customers: reading (B, 4.1-4.5). Writing is in lib/actions/customers.ts.

export const CUSTOMER_FILTERS: CustomerFilter[] = ["all", "consent", "no_consent", "has_vehicle"];
export const CUSTOMER_SORTS: CustomerSort[] = ["number", "name", "created"];
const PAGE_SIZE = 50; // D-35

/** One page of customers. Search, filters and sorting run in the database (customer_list). */
export async function getCustomers(params: {
  q?: string;
  filter?: CustomerFilter;
  sort?: CustomerSort;
  dir?: "asc" | "desc";
  page?: number;
}): Promise<Page<CustomerRow>> {
  await requirePermission("customers");
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_list", {
    p_q: params.q?.trim() || undefined,
    p_filter: params.filter ?? "all",
    p_sort: params.sort ?? "number",
    p_dir: params.dir ?? "desc",
    p_page: page,
    p_page_size: PAGE_SIZE,
  });
  if (error) throw new Error(`customer_list: ${error.message}`);

  return {
    rows: data.map((r) => ({
      id: r.id,
      number: r.number,
      name: r.full_name,
      phone: r.phone,
      area: r.area,
      referral: r.referral,
      vehicles: r.vehicles,
      whatsappConsent: r.whatsapp_consent,
      createdAt: r.created_at,
    })),
    total: data.length ? Number(data[0].total) : 0,
    page,
    pageSize: PAGE_SIZE,
  };
}
