"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/actions/types";
import { requirePermission, requireStaff } from "@/lib/queries/session";
import { createClient } from "@/lib/supabase/server";

// Exchange rates (D-49): the office confirms today's rate, and anyone converts an amount.
// Rates and amounts travel as text and are worked out in the database (D-15, D-36).

type Fail = { ok: false; error: { code: "invalid_input" | "forbidden" | "unknown"; message: string; field?: string } };
const fail = (code: Fail["error"]["code"], message: string, field?: string): Fail => ({ ok: false, error: { code, message, field } });

const RATE = /^\d{1,2}(\.\d{1,6})?$/;
const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
const CURRENCIES = ["ILS", "USD", "JOD"] as const;

const toLatin = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٫,]/g, ".").trim();

export async function setOfficeRate(currency: string, rate: string): Promise<ActionResult<null>> {
  await requirePermission("finance");
  if (currency !== "USD" && currency !== "JOD") return fail("invalid_input", "العملة مش مفهومة.");
  const r = toLatin(rate);
  if (!RATE.test(r) || Number(r) <= 0) return fail("invalid_input", "اكتبي السعر رقم، مثلًا 4.72", currency);
  const supabase = await createClient();
  // numeric in the database: the text goes as it is, no float on the way (D-15).
  const { error } = await supabase.rpc("set_office_rate", { p_currency: currency, p_rate: r as unknown as number });
  if (error) return fail("unknown", "ما انحفظ السعر. جرّبي مرة ثانية.", currency);
  revalidatePath("/finance");
  revalidatePath("/finance/pay");
  return { ok: true, data: null };
}

export async function convertAmount(amount: string, from: string, to: string): Promise<ActionResult<{ amount: string; rate: string }>> {
  await requireStaff();
  const a = toLatin(amount);
  if (!AMOUNT.test(a)) return fail("invalid_input", "اكتبي المبلغ رقم، بخانتين عشريتين بالكثير.", "amount");
  if (!CURRENCIES.includes(from as (typeof CURRENCIES)[number]) || !CURRENCIES.includes(to as (typeof CURRENCIES)[number])) {
    return fail("invalid_input", "العملة مش مفهومة.");
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("convert_amount", { p_amount: a as unknown as number, p_from: from, p_to: to });
  if (error) {
    return fail("unknown", /no rate/.test(error.details ?? error.message) ? "لسا ما في سعر لهالعملة." : "ما قدرنا نحسب. جرّبي مرة ثانية.");
  }
  const res = data as { amount: string; rate: string };
  return { ok: true, data: { amount: res.amount, rate: res.rate } };
}
