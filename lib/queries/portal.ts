import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { Money, PaymentMethod, PortalDoc, PortalOpen } from "@/lib/queries/types";

// The customer portal /c/[token] (9.1-9.2, D-27). No signed-in user, so it reads with the secret
// key, but only through portal_open(), which compares the token's hash, counts the open, and
// returns this customer's documents, what they owe and their payments: nothing sensitive.

const TOKEN = /^[A-Za-z0-9_-]{40,60}$/;

type Db = {
  state: "ok" | "not_found";
  customer_id?: string;
  first_name?: string;
  office?: string | null;
  office_whatsapp?: string | null;
  documents?: { kind: PortalDoc["kind"]; id: string; title: string; detail: string | null; expires_on: string; days_left: number; renew_requested?: boolean }[];
  remaining?: { currency: Money["currency"]; amount: string }[];
  payments?: { paid_at: string; amount: string; currency: Money["currency"]; method: PaymentMethod }[];
};

export async function openPortal(token: string): Promise<PortalOpen> {
  const admin = createAdminClient();
  // A malformed token still asks the database, which answers with the office's WhatsApp only.
  const { data, error } = await admin.rpc("portal_open", { p_token: TOKEN.test(token) ? token : "" });
  if (error || !data) return { state: "not_found", office: null, officeWhatsapp: null };
  const d = data as unknown as Db;
  if (d.state !== "ok" || !d.customer_id) return { state: "not_found", office: d.office ?? null, officeWhatsapp: d.office_whatsapp ?? null };
  return {
    state: "ok",
    customerId: d.customer_id,
    firstName: d.first_name ?? "",
    office: d.office ?? "مكتب الوفاء للتأمين",
    officeWhatsapp: d.office_whatsapp ?? null,
    documents: (d.documents ?? []).map((x) => ({
      kind: x.kind,
      id: x.id,
      title: x.title,
      detail: x.detail,
      expiresOn: x.expires_on,
      daysLeft: x.days_left,
      renewRequested: x.renew_requested ?? false,
    })),
    remaining: (d.remaining ?? []).map((r) => ({ amount: r.amount, currency: r.currency })),
    payments: (d.payments ?? []).map((p) => ({ paidAt: p.paid_at, amount: { amount: p.amount, currency: p.currency }, method: p.method })),
  };
}
