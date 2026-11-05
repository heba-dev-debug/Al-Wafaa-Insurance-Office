"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/actions/types";
import { requirePermission } from "@/lib/queries/session";
import { createClient } from "@/lib/supabase/server";

// Vehicles and properties (B, 4.5). RLS decides who may write; the database tidies the plate and
// chassis number and refuses a car that is already on file (D-38). Messages in Arabic.

export type VehicleInput = {
  customerId: string;
  plate: string;
  make?: string | null;
  model?: string | null;
  year?: string | null; // as typed; checked here and by the database
  chassisNo?: string | null;
};

export type PropertyInput = {
  customerId: string;
  kind: "house" | "apartment" | "shop" | "building" | "land" | "warehouse" | "other";
  address?: string | null;
  area?: string | null;
  description?: string | null;
};

const clean = (v?: string | null) => (v && v.trim() ? v.trim() : null);
const fail = (code: "invalid_input" | "forbidden" | "not_found" | "unknown", message: string, field?: string) =>
  ({ ok: false, error: { code, message, field } }) as const;

async function canWrite() {
  const viewer = await requirePermission("customers");
  return viewer.role !== "followup";
}

export async function saveVehicle(input: VehicleInput, id?: string): Promise<ActionResult<{ id: string }>> {
  if (!(await canWrite())) return fail("forbidden", "ما عندك صلاحية تضيف أو تعدّل مركبات.");
  const plate = clean(input.plate);
  if (!plate || !/[0-9٠-٩]/.test(plate)) return fail("invalid_input", "رقم اللوحة لازم ينكتب، وفيه أرقام.", "plate");
  let year: number | null = null;
  if (clean(input.year)) {
    year = Number(clean(input.year)!.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)));
    if (!Number.isInteger(year) || year < 1950 || year > 2100) return fail("invalid_input", "سنة الصنع مش صحيحة.", "year");
  }
  const row = {
    customer_id: input.customerId,
    plate,
    make: clean(input.make),
    model: clean(input.model),
    year,
    chassis_no: clean(input.chassisNo),
  };
  const supabase = await createClient();
  const query = id
    ? supabase.from("vehicles").update(row).eq("id", id).is("archived_at", null).select("id").single()
    : supabase.from("vehicles").insert(row).select("id").single();
  const { data, error } = await query;
  if (error) {
    if (error.message.includes("vehicles_plate_key")) {
      return fail("invalid_input", "هاي اللوحة مسجّلة على مركبة ثانية. إذا انباعت، عدّل المالك من ملف المالك القديم.", "plate");
    }
    if (error.message.includes("vehicles_chassis_key")) return fail("invalid_input", "رقم الشاصي مسجّل على مركبة ثانية.", "chassisNo");
    if (error.message.includes("chassis_no")) return fail("invalid_input", "رقم الشاصي لازم يكون 5 لـ 25 حرف إنجليزي ورقم.", "chassisNo");
    if (error.code === "PGRST116") return fail("not_found", "المركبة مش موجودة أو مؤرشفة.");
    return fail("unknown", "ما انحفظت المركبة. ممكن تزبط من المحاولة الثانية.");
  }
  revalidatePath(`/customers/${input.customerId}`);
  return { ok: true, data: { id: data.id } };
}

export async function saveProperty(input: PropertyInput, id?: string): Promise<ActionResult<{ id: string }>> {
  if (!(await canWrite())) return fail("forbidden", "ما عندك صلاحية تضيف أو تعدّل عقارات.");
  const address = clean(input.address);
  const area = clean(input.area);
  if (!address && !area) return fail("invalid_input", "العنوان أو المنطقة لازم ينكتب.", "address");
  const row = { customer_id: input.customerId, kind: input.kind, address, area, description: clean(input.description) };
  const supabase = await createClient();
  const query = id
    ? supabase.from("properties").update(row).eq("id", id).is("archived_at", null).select("id").single()
    : supabase.from("properties").insert(row).select("id").single();
  const { data, error } = await query;
  if (error) {
    if (error.code === "PGRST116") return fail("not_found", "العقار مش موجود أو مؤرشف.");
    return fail("unknown", "ما انحفظ العقار. ممكن يزبط من المحاولة الثانية.");
  }
  revalidatePath(`/customers/${input.customerId}`);
  return { ok: true, data: { id: data.id } };
}

/** Archive a vehicle or a property with a reason (D-16). */
export async function archiveAsset(
  kind: "vehicle" | "property",
  id: string,
  customerId: string,
  reason: string,
): Promise<ActionResult<null>> {
  if (!(await canWrite())) return fail("forbidden", "ما عندك صلاحية تأرشف.");
  if (!reason.trim()) return fail("invalid_input", "السبب لازم ينكتب.", "reason");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("archive_record", {
    p_table: kind === "vehicle" ? "public.vehicles" : "public.properties",
    p_id: id,
    p_reason: reason.trim(),
  });
  if (error || data !== true) return fail("not_found", "ما انأرشف: ممكن يكون مؤرشف من قبل.");
  revalidatePath(`/customers/${customerId}`);
  return { ok: true, data: null };
}
