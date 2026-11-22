import "server-only";

import { requireStaff } from "@/lib/queries/session";
import type { ExchangeRate } from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";

// Today's exchange rates (D-49): the office's of today if confirmed, else the bank's latest.

export async function getExchangeRates(): Promise<ExchangeRate[]> {
  await requireStaff();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("current_exchange_rates");
  if (error) throw new Error(`current_exchange_rates: ${error.message}`);
  return (data ?? []).map((r) => ({
    currency: r.currency as ExchangeRate["currency"],
    rate: r.ils_per_unit === null ? null : String(r.ils_per_unit),
    source: (r.source as ExchangeRate["source"]) ?? null,
    rateOn: r.rate_on ?? null,
    bankRate: r.bank_rate === null ? null : String(r.bank_rate),
    bankOn: r.bank_on ?? null,
    confirmedToday: r.confirmed_today,
  }));
}
