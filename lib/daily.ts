import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { pushKeys, sendPush } from "@/lib/webpush";

// The morning job (D-48, D-49), called by .github/workflows/daily.yml through /api/daily:
//   rates: the Bank of Israel's rates for the dollar and the dinar, for the office to confirm;
//   push:  each staff device gets its summary from push_digest() (counts only, no customer).
// Both are safe to run twice: a day's bank rate is kept once, and a summary is just sent again.

const BANK_URL = "https://boi.org.il/PublicApi/GetExchangeRates";

type BankRate = { key: string; currentExchangeRate: number; unit: number; lastUpdate: string };

export async function fetchBankRates(): Promise<{ on: string; rates: Record<string, string> }> {
  const res = await fetch(BANK_URL, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`bank rates: ${res.status}`);
  const data = (await res.json()) as { exchangeRates?: BankRate[] };
  const rates: Record<string, string> = {};
  let on = "";
  for (const r of data.exchangeRates ?? []) {
    if (r.key !== "USD" && r.key !== "JOD") continue;
    if (!(r.currentExchangeRate > 0) || !(r.unit > 0)) continue;
    // Shekels for one unit, as text, so no float reaches the database (D-15).
    rates[r.key] = (r.currentExchangeRate / r.unit).toFixed(6);
    // The bank's day, in Palestine's time (D-12).
    on = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hebron" }).format(new Date(r.lastUpdate));
  }
  if (!on || Object.keys(rates).length === 0) throw new Error("bank rates: no dollar or dinar in the answer");
  return { on, rates };
}

export async function runRates() {
  const { on, rates } = await fetchBankRates();
  const db = createAdminClient();
  const { data, error } = await db.rpc("record_bank_rates", { p_on: on, p_rates: rates });
  if (error) throw new Error(`record_bank_rates: ${error.message}`);
  return { on, rates, added: data };
}

export async function runPush(siteUrl: string) {
  const keys = pushKeys(siteUrl);
  const db = createAdminClient();
  // Today's summary is saved first (the bell 🔔), then each device gets its owner's.
  const saved = await db.rpc("daily_notifications");
  if (saved.error) throw new Error(`daily_notifications: ${saved.error.message}`);
  const { data, error } = await db.rpc("push_digest");
  if (error) throw new Error(`push_digest: ${error.message}`);
  let sent = 0;
  let failed = 0;
  let gone = 0;
  if (!keys) return { saved: saved.data, skipped: "the VAPID keys are not set" };
  for (const row of data ?? []) {
    if (!row.body) continue;
    const out = await sendPush(row, { title: row.title, body: row.body, url: row.url, tag: "daily" }, keys);
    await db.rpc("push_result", { p_id: row.id, p_ok: out.ok, p_gone: out.gone, p_error: out.error });
    if (out.ok) sent++;
    else if (out.gone) gone++;
    else failed++;
  }
  return { saved: saved.data, devices: data?.length ?? 0, sent, failed, gone };
}
