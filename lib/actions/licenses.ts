"use server";

import { revalidatePath } from "next/cache";

import type { ActionErrorCode, ActionResult } from "@/lib/actions/types";
import { requirePermission } from "@/lib/queries/session";
import type { LicenseInput, LicenseKind } from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";

// Licenses: writing (B, 4.9). The database checks and saves (save_license, cancel_license; D-36),
// and keeps the number encrypted (D-28).

type Saved = { id: string; kind: LicenseKind };
type DbResult = { ok: true; id: string; kind: LicenseKind } | { ok: false; code: string; field?: string; message?: string };

const CODES: ActionErrorCode[] = ["invalid_input", "forbidden", "not_found", "already_renewed"];
const digits = (v?: string | null) =>
  (v ?? "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).trim();
const clean = (v?: string | null) => (v && v.trim() ? v.trim() : null);

async function canWrite() {
  const viewer = await requirePermission("licenses");
  return viewer.role !== "followup";
}

function fail(res: { code?: string; field?: string; message?: string }, fallback: string): ActionResult<never> {
  const code = CODES.find((c) => c === res.code) ?? "unknown";
  return { ok: false, error: { code, message: res.message ?? fallback, field: res.field } };
}

async function save(input: LicenseInput, renewedFromId?: string): Promise<ActionResult<Saved>> {
  if (!(await canWrite())) return { ok: false, error: { code: "forbidden", message: "ما عندك صلاحية تضيف أو تجدد رخص." } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_license", {
    p: {
      kind: input.kind,
      customer_id: input.customerId,
      renewed_from_id: renewedFromId ?? null,
      issued_on: input.issuedOn || null,
      expires_on: input.expiresOn,
      number: clean(digits(input.number)),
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
      policy_id: input.policyId || null,
      type_id: input.typeId || null,
      category: clean(input.category),
    },
  });
  if (error) return { ok: false, error: { code: "unknown", message: "ما انحفظت الرخصة. ممكن تزبط من المحاولة الثانية." } };
  const res = data as DbResult;
  if (!res.ok) return fail(res, "ما انحفظت الرخصة.");
  revalidatePath("/licenses");
  revalidatePath(`/customers/${input.customerId}`);
  if (renewedFromId) revalidatePath(`/licenses/${input.kind}/${renewedFromId}`);
  return { ok: true, data: { id: res.id, kind: res.kind } };
}

/** A new vehicle or personal license (4.9). */
export async function createLicense(input: LicenseInput): Promise<ActionResult<Saved>> {
  return save(input);
}

/** Renew (D-19): a new license pointing back at the old one, which becomes «مجددة». */
export async function renewLicense(oldId: string, input: LicenseInput): Promise<ActionResult<Saved>> {
  return save(input, oldId);
}

/** Cancel with a reason (D-20). */
export async function cancelLicense(kind: LicenseKind, id: string, reason: string): Promise<ActionResult<null>> {
  if (!(await canWrite())) return { ok: false, error: { code: "forbidden", message: "ما عندك صلاحية تلغي رخص." } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cancel_license", { p_kind: kind, p_id: id, p_reason: reason });
  if (error) return { ok: false, error: { code: "unknown", message: "ما انلغت الرخصة. ممكن تزبط من المحاولة الثانية." } };
  const res = data as { ok: boolean; code?: string; field?: string; message?: string };
  if (!res.ok) return fail(res, "ما انلغت الرخصة.");
  revalidatePath("/licenses");
  revalidatePath(`/licenses/${kind}/${id}`);
  return { ok: true, data: null };
}

/** The full license number, for staff with sensitive; every try is logged (D-28). */
export async function revealLicenseNumber(kind: LicenseKind, id: string): Promise<ActionResult<{ number: string }>> {
  await requirePermission("licenses");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reveal_license_number", { p_kind: kind, p_id: id });
  if (error) return { ok: false, error: { code: "unknown", message: "ما قدرنا نفتح الرقم." } };
  const res = data as { ok: boolean; number?: string; code?: string };
  if (res.ok && res.number) return { ok: true, data: { number: res.number } };
  if (res.code === "not_found") return { ok: false, error: { code: "not_found", message: "ما في رقم رخصة محفوظ." } };
  return { ok: false, error: { code: "forbidden", message: "إظهار الرقم بيحتاج صلاحية «البيانات الحساسة»." } };
}
