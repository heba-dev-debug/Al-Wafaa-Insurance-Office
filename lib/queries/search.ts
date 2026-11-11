import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission, requireStaff } from "@/lib/queries/session";
import type { Option } from "@/lib/queries/types";

// Advanced search (B, 7.2, R-13): several criteria together, in the database (D-34, D-35).

export type AdvancedResult = { total: number; rows: Record<string, unknown>[]; totals?: Record<string, string> };
const PAGE_SIZE = 50;

// Only the criteria the form knows, trimmed; empty ones are dropped.
function clean(input: Record<string, string | undefined>, keys: readonly string[]) {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = input[k]?.trim().slice(0, 100);
    if (v) out[k] = v;
  }
  return out;
}

export const POLICY_CRITERIA = [
  "name", "phone", "customer_number", "policy_number", "plate", "type", "company",
  "starts_from", "starts_to", "expires_from", "expires_to", "premium_min", "premium_max", "state", "staff", "source",
] as const;
export const PAYMENT_CRITERIA = ["number", "receipt", "amount_min", "amount_max", "from", "to", "method", "staff", "customer"] as const;

export async function searchPolicies(input: Record<string, string | undefined>, page: number): Promise<AdvancedResult> {
  await requirePermission("policies");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("advanced_policies", { p: { ...clean(input, POLICY_CRITERIA), page, size: PAGE_SIZE } });
  if (error) throw new Error(`advanced_policies: ${error.message}`);
  return data as unknown as AdvancedResult;
}

export async function searchPayments(input: Record<string, string | undefined>, page: number): Promise<AdvancedResult> {
  await requirePermission("finance");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("advanced_payments", { p: { ...clean(input, PAYMENT_CRITERIA), page, size: PAGE_SIZE } });
  if (error) throw new Error(`advanced_payments: ${error.message}`);
  return data as unknown as AdvancedResult;
}

/** The active staff's names, for the "staff member" filter. */
export async function getStaffOptions(): Promise<Option[]> {
  await requireStaff();
  const supabase = await createClient();
  const { data } = await supabase.rpc("staff_options");
  return data ?? [];
}

export const SEARCH_PAGE_SIZE = PAGE_SIZE;
