import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { ConfirmAnswer, Confirmation } from "@/lib/queries/types";

// The public confirmation page (6.6, D-23). There is no signed-in user, so it reads with the
// secret key, but only through confirmation_lookup(), which takes the token, compares its hash,
// and returns the first name, the document and its date: nothing sensitive, no amounts.

const TOKEN = /^[A-Za-z0-9_-]{40,60}$/;

type Db = {
  state: "ok" | "expired" | "not_found";
  first_name?: string;
  document?: string;
  detail?: string | null;
  expires_on?: string;
  days_left?: number;
  answered?: ConfirmAnswer | null;
  office?: string;
  office_whatsapp?: string | null;
};

export async function getConfirmation(token: string): Promise<Confirmation> {
  if (!TOKEN.test(token)) return { state: "not_found", office: null, officeWhatsapp: null };
  const { data, error } = await createAdminClient().rpc("confirmation_lookup", { p_token: token });
  if (error || !data) return { state: "not_found", office: null, officeWhatsapp: null };
  const d = data as unknown as Db;
  if (d.state !== "ok") return { state: d.state, office: d.office ?? null, officeWhatsapp: d.office_whatsapp ?? null };
  return {
    state: "ok",
    firstName: d.first_name ?? "",
    document: d.document ?? "",
    detail: d.detail ?? null,
    expiresOn: d.expires_on ?? "",
    daysLeft: d.days_left ?? 0,
    answered: d.answered ?? null,
    office: d.office ?? "مكتب الوفاء للتأمين",
    officeWhatsapp: d.office_whatsapp ?? null,
  };
}
