import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type {
  ContactOutcome,
  CustomerDoc,
  CustomerFile,
  CustomerFilter,
  CustomerForEdit,
  CustomerRow,
  CustomerSort,
  MergePreview,
  Money,
  Page,
  PortalLinkState,
  ReferralSource,
  TimelineItem,
} from "@/lib/queries/types";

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

/** A customer as the edit form needs it, or null. The identity number stays masked (D-28). */
export async function getCustomerForEdit(id: string): Promise<CustomerForEdit | null> {
  await requirePermission("customers");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data: c } = await supabase
    .from("customers")
    .select("id, number, full_name, email, area, address, referral_source_id, notes, whatsapp_consent")
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  if (!c) return null;
  const [{ data: phones }, { data: identity }] = await Promise.all([
    supabase
      .from("customer_phones")
      .select("phone, label, is_primary, created_at")
      .eq("customer_id", id)
      .is("archived_at", null)
      .order("is_primary", { ascending: false })
      .order("created_at"),
    // followup gets no row here (RLS), so the masked number simply isn't shown.
    supabase.from("customer_identities").select("id_type, last4").eq("customer_id", id).is("archived_at", null).maybeSingle(),
  ]);
  return {
    id: c.id,
    number: c.number,
    fullName: c.full_name,
    email: c.email,
    area: c.area,
    address: c.address,
    referralSourceId: c.referral_source_id,
    notes: c.notes,
    whatsappConsent: c.whatsapp_consent,
    phones: (phones ?? []).map((p) => ({ phone: p.phone, label: p.label })),
    identityLast4: identity?.last4 ?? null,
    identityType: identity?.id_type ?? null,
  };
}

/**
 * "مين أحاله؟" choices, in the order set in settings (4.10). Stopped ones aren't offered, except
 * `keep`: the one a customer being edited already has.
 */
export async function getReferralSources(keep?: string | null): Promise<ReferralSource[]> {
  await requirePermission("customers");
  const supabase = await createClient();
  const { data } = await supabase
    .from("referral_sources")
    .select("id, name, is_active")
    .is("archived_at", null)
    .order("sort_order")
    .order("name");
  return (data ?? []).filter((s) => s.is_active || s.id === keep).map((s) => ({ id: s.id, name: s.name }));
}

/** Everything the customer file shows (4.3), or null when not found or archived. */
export async function getCustomerFile(id: string): Promise<CustomerFile | null> {
  await requirePermission("customers");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  // Two links join customers and referral_sources (who referred this customer, and a source that
  // is a customer), so the embed names the one it means.
  const { data: c, error } = await supabase
    .from("customers")
    .select(
      "id, number, full_name, created_at, email, area, address, notes, whatsapp_consent, consent_at, referral_sources!customers_referral_source_id_fkey(name)",
    )
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  // A failed query is an error page, never a quiet "not found" that hides it.
  if (error) throw new Error(`customer file: ${error.message}`);
  if (!c) return null;

  const [phones, identity, vehicles, properties, documents, timeline] = await Promise.all([
    supabase
      .from("customer_phones")
      .select("phone, label, is_primary, on_whatsapp")
      .eq("customer_id", id)
      .is("archived_at", null)
      .order("is_primary", { ascending: false })
      .order("created_at"),
    // followup gets no row here (RLS), so nothing about the identity is shown to them.
    supabase.from("customer_identities").select("id_type, last4").eq("customer_id", id).is("archived_at", null).maybeSingle(),
    supabase.from("vehicles").select("id, plate, make, model, year, chassis_no").eq("customer_id", id).is("archived_at", null).order("created_at"),
    supabase
      .from("properties")
      .select("id, kind, address, area, description")
      .eq("customer_id", id)
      .is("archived_at", null)
      .order("created_at"),
    supabase.rpc("customer_documents", { p_customer: id }),
    supabase.rpc("customer_timeline", { p_customer: id }),
  ]);

  return {
    id: c.id,
    number: c.number,
    name: c.full_name,
    createdAt: c.created_at,
    phones: (phones.data ?? []).map((p) => ({ number: p.phone, label: p.label, isPrimary: p.is_primary })),
    email: c.email,
    area: c.area,
    address: c.address,
    referral: c.referral_sources?.name ?? null,
    notes: c.notes,
    whatsappConsent: c.whatsapp_consent,
    consentAt: c.consent_at,
    identity: identity.data ? { type: identity.data.id_type, last4: identity.data.last4 } : null,
    vehicles: (vehicles.data ?? []).map((v) => ({ id: v.id, plate: v.plate, make: v.make, model: v.model, year: v.year, chassisNo: v.chassis_no })),
    properties: properties.data ?? [],
    whatsappPhone: (phones.data ?? []).find((p) => p.on_whatsapp !== false)?.phone ?? null,
    documents: ((documents.data ?? []) as unknown as DbDoc[]).map((d) => ({
      kind: d.kind,
      id: d.id,
      title: d.title,
      detail: d.detail,
      status: d.status,
      expiresOn: d.expires_on,
      daysLeft: d.days_left,
    })),
    timeline: ((timeline.data ?? []) as unknown as DbEvent[]).map(toTimelineItem),
  };
}

type DbDoc = {
  kind: CustomerDoc["kind"];
  id: string;
  title: string;
  detail: string | null;
  status: CustomerDoc["status"];
  expires_on: string;
  days_left: number;
};
type DbEvent = {
  kind: TimelineItem["kind"];
  at: string;
  ref: string | null;
  amount: string | null;
  currency: Money["currency"] | null;
  reversed: boolean;
  detail: string | null;
  staff: string | null;
};

function toTimelineItem(e: DbEvent): TimelineItem {
  switch (e.kind) {
    case "payment":
      return { kind: e.kind, at: e.at, id: e.detail ?? "", ref: e.ref ?? "", amount: { amount: e.amount ?? "0", currency: e.currency ?? "ILS" }, reversed: e.reversed, staff: e.staff };
    case "receivable":
      return { kind: e.kind, at: e.at, id: e.detail ?? "", ref: e.ref ?? "", amount: { amount: e.amount ?? "0", currency: e.currency ?? "ILS" }, staff: e.staff };
    case "contact":
      return { kind: e.kind, at: e.at, outcome: e.detail as ContactOutcome, staff: e.staff };
    case "whatsapp_message":
    case "whatsapp_call":
      return { kind: e.kind, at: e.at, status: e.detail ?? "", staff: e.staff };
    default:
      return { kind: e.kind, at: e.at, ref: e.ref ?? "", type: e.detail ?? "", staff: e.staff };
  }
}

/** The customer's portal link (9.1): whether one works, when it went out, how often it was opened. */
export async function getPortalLink(customerId: string): Promise<PortalLinkState | null> {
  await requirePermission("customers");
  const supabase = await createClient();
  const { data } = await supabase
    .from("portal_links")
    .select("created_at, open_count, last_opened_at")
    .eq("customer_id", customerId)
    .is("revoked_at", null)
    .maybeSingle();
  if (!data) return null;
  return { sentAt: data.created_at, openCount: data.open_count, lastOpenedAt: data.last_opened_at };
}

/** A customer's id from their number ("C-00012" or "12"), for the merge screen (4.4). */
export async function findCustomerId(number: string): Promise<string | null> {
  await requirePermission("customers");
  const digits = number.trim().replace(/^c-?/i, "").replace(/\D/g, "");
  if (!digits) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("customers")
    .select("id")
    .eq("number", `C-${digits.padStart(5, "0")}`)
    .maybeSingle();
  return data?.id ?? null;
}

type DbMergeSide = { id: string; number: string; full_name: string; archived: boolean };
type DbMergePreview =
  | { ok: true; keep: DbMergeSide; merge: DbMergeSide; moves: Record<string, number> }
  | { ok: false; code: string; message: string };

const side = (s: DbMergeSide) => ({ id: s.id, number: s.number, name: s.full_name, archived: s.archived });

/** Both customers and how many rows move (merge_preview, the manager only). */
export async function getMergePreview(keepId: string, mergeId: string): Promise<MergePreview | null> {
  await requirePermission("customers");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("merge_preview", { p_keep: keepId, p_merge: mergeId });
  if (error) throw new Error(`merge_preview: ${error.message}`);
  const res = data as DbMergePreview;
  if (!res.ok) return null;
  const moves = Object.fromEntries(Object.entries(res.moves).map(([t, n]) => [t.replace(/^public\./, ""), Number(n)]));
  return { keep: side(res.keep), merge: side(res.merge), moves };
}
