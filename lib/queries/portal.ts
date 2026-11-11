import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { PortalOpen } from "@/lib/queries/types";

// The customer portal /c/[token] (9.1, D-27). No signed-in user, so it reads with the secret key,
// but only through portal_open(), which compares the token's hash, counts the open, and returns
// the customer's first name and the office: nothing sensitive (9.2 adds the documents).

const TOKEN = /^[A-Za-z0-9_-]{40,60}$/;

type Db = {
  state: "ok" | "not_found";
  customer_id?: string;
  first_name?: string;
  office?: string | null;
  office_whatsapp?: string | null;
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
  };
}
