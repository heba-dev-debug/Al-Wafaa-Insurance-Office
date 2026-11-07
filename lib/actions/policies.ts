"use server";

import { revalidatePath } from "next/cache";

import type { ActionErrorCode, ActionResult } from "@/lib/actions/types";
import { requirePermission } from "@/lib/queries/session";
import type { PolicyInput } from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";

// Policies: writing (B, 4.7-4.8). The database checks and saves everything in one go
// (create_policy, D-36); this turns its answer into an ActionResult.

type Created = { id: string; number: string; receivableNumber: string | null };
type DbResult =
  | { ok: true; id: string; number: string; receivable_id: string | null; receivable_number: string | null }
  | { ok: false; code: string; field?: string; message?: string };

const CODES: ActionErrorCode[] = ["invalid_input", "forbidden", "not_found", "duplicate_receipt", "already_renewed"];

// Arabic-Indic digits to 0-9, so "٢٠٢٠" and "١٢" are read like "2020" and "12".
const digits = (v?: string | null) => (v ?? "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).trim();
const clean = (v?: string | null) => (v && v.trim() ? v.trim() : null);

function toPayload(input: PolicyInput) {
  return {
      customer_id: input.customerId,
      type_id: input.typeId,
      company_id: input.companyId,
      number: input.number,
      issued_on: input.issuedOn || null,
      starts_on: input.startsOn,
      expires_on: input.expiresOn,
      sum_insured: input.sumInsured || null,
      premium: input.premium,
      currency: input.currency,
      notes: clean(input.notes),
      vehicle_id: input.vehicleId || null,
      new_vehicle: input.newVehicle
        ? {
            plate: input.newVehicle.plate,
            make: clean(input.newVehicle.make),
            model: clean(input.newVehicle.model),
            year: digits(input.newVehicle.year) || null,
          }
        : null,
      property_id: input.propertyId || null,
      new_property: input.newProperty
        ? { kind: input.newProperty.kind, address: clean(input.newProperty.address), area: clean(input.newProperty.area) }
        : null,
      paper_ref: input.paperRef
        ? {
            ledger_id: input.paperRef.ledgerId,
            page: digits(input.paperRef.page),
            line: digits(input.paperRef.line) || null,
            receipt_no: clean(input.paperRef.receiptNo),
          }
        : null,
  };
}

function toResult(data: unknown, error: { message: string } | null): ActionResult<Created> {
  if (error) {
    return { ok: false, error: { code: "unknown", message: "ما انحفظت البوليصة. ممكن تزبط من المحاولة الثانية." } };
  }
  const res = data as DbResult;
  if (!res.ok) {
    const code = CODES.find((c) => c === res.code) ?? "unknown";
    return { ok: false, error: { code, message: res.message ?? "ما انحفظت البوليصة.", field: res.field } };
  }
  return { ok: true, data: { id: res.id, number: res.number, receivableNumber: res.receivable_number } };
}

async function canWrite() {
  const viewer = await requirePermission("policies");
  return viewer.role !== "followup";
}

function refresh(customerId: string, ...policyIds: string[]) {
  revalidatePath("/policies");
  for (const id of policyIds) revalidatePath(`/policies/${id}`);
  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/finance");
}

/** A new policy, with its receivable for the premium and its paper reference (4.7). */
export async function createPolicy(input: PolicyInput): Promise<ActionResult<Created>> {
  if (!(await canWrite())) return { ok: false, error: { code: "forbidden", message: "ما عندك صلاحية تضيف بوالص." } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_policy", { p: toPayload(input) });
  const result = toResult(data, error);
  if (result.ok) refresh(input.customerId, result.data.id);
  return result;
}

/**
 * Renew a policy (4.8, D-19): a new policy pointing back at the old one, which becomes
 * "مجددة". The new premium gets its own receivable. The customer is always the old one's.
 */
export async function renewPolicy(oldId: string, input: PolicyInput): Promise<ActionResult<Created>> {
  if (!(await canWrite())) return { ok: false, error: { code: "forbidden", message: "ما عندك صلاحية تجدد بوالص." } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("renew_policy", { p_old: oldId, p: toPayload(input) });
  const result = toResult(data, error);
  if (result.ok) refresh(input.customerId, result.data.id, oldId);
  return result;
}

/** Cancel with a reason (D-20). The receivable stays; money is settled in the money screens. */
export async function cancelPolicy(id: string, reason: string): Promise<ActionResult<null>> {
  if (!(await canWrite())) return { ok: false, error: { code: "forbidden", message: "ما عندك صلاحية تلغي بوالص." } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cancel_policy", { p_id: id, p_reason: reason });
  if (error) return { ok: false, error: { code: "unknown", message: "ما انلغت البوليصة. ممكن تزبط من المحاولة الثانية." } };
  const res = data as { ok: boolean; code?: string; field?: string; message?: string };
  if (!res.ok) {
    const code = CODES.find((c) => c === res.code) ?? "unknown";
    return { ok: false, error: { code, message: res.message ?? "ما انلغت البوليصة.", field: res.field } };
  }
  const { data: row } = await supabase.from("policies").select("customer_id").eq("id", id).maybeSingle();
  refresh(row?.customer_id ?? "", id);
  return { ok: true, data: null };
}
