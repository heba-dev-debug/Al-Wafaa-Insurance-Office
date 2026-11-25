"use server";

import { revalidatePath } from "next/cache";

import type { ActionErrorCode, ActionResult } from "@/lib/actions/types";
import { cashAmounts, type DbAmounts } from "@/lib/cash";
import { requirePermission } from "@/lib/queries/session";
import type { CashAmount, CashCount, DebtInput, Money, PaymentInput, PaymentPreview } from "@/lib/queries/types";
import { createClient } from "@/lib/supabase/server";
import { hebronLocalToIso } from "@/lib/time";

// Money: writing (A, 5.2-5.4). record_payment and reverse_payment in the database check every
// rule (D-15, D-36); this passes the input along and turns their answer into an ActionResult.

const MESSAGES: Partial<Record<ActionErrorCode, string>> = {
  overpayment: "المبلغ أكبر من المتبقي. إذا الزيادة رصيد للعميل، علّمي «الزيادة رصيد للعميل».",
  currency_mismatch: "عملة الدفعة لازم تكون نفس عملة الذمة.",
  future_date: "تاريخ الدفعة ما بيصير يكون بالمستقبل.",
  duplicate_receipt: "رقم السند هاد مستخدم بنفس الدفتر. تأكدي من الرقم.",
  already_reversed: "هالدفعة انصحّحت قبل.",
  already_closed: "صندوق هاليوم انسكّر قبل، والإغلاق ما بيتعدّل.",
  forbidden: "ما عندك صلاحية لهالخطوة.",
  not_found: "ما لقينا العميل أو الذمة. ممكن انأرشفت، رجّعي حمّلي الصفحة.",
  invalid_input: "في معلومة ناقصة أو غلط بالدفعة.",
};

const KNOWN = Object.keys(MESSAGES) as ActionErrorCode[];

// Which box the error belongs under, so the form can show it there.
const FIELD: Partial<Record<ActionErrorCode, string>> = {
  overpayment: "amount",
  currency_mismatch: "currency",
  future_date: "paidAt",
  duplicate_receipt: "receiptNo",
};

function fail(code: ActionErrorCode, message?: string): { ok: false; error: { code: ActionErrorCode; message: string; field?: string } } {
  return { ok: false, error: { code, message: message ?? MESSAGES[code] ?? "صار خطأ. جرّبي كمان مرة.", field: FIELD[code] } };
}

// A table rule the function doesn't check itself (23514): name the box instead of "try again".
const CHECKS: [string, string, string][] = [
  ["payments_payer_phone_check", "payerPhone", "رقم موبايل الدافع ناقص أو مش صحيح."],
  ["paper_refs_page_check", "page", "رقم الصفحة لازم يكون بين 1 و10000."],
  ["paper_refs_line_check", "line", "رقم السطر لازم يكون بين 1 و1000."],
  ["paper_refs_receipt_no_check", "receiptNo", "رقم السند أطول من 30 خانة."],
];

function fromDb(error: { message: string; details?: string | null; code?: string }) {
  const code = KNOWN.find((c) => c === error.message);
  if (!code) {
    const check = CHECKS.find(([name]) => error.message.includes(name));
    if (check) return { ok: false as const, error: { code: "invalid_input" as const, message: check[2], field: check[1] } };
    // Anything else is unexpected: keep it in the server log, so the cause can be found later.
    console.error("record_payment failed", { code: error.code, message: error.message, details: error.details });
    return fail("unknown", "ما انحفظت الدفعة. ممكن تزبط من المحاولة الثانية.");
  }
  // invalid_input covers several cases: the database's detail says which (in English, for the log).
  if (code === "invalid_input" && error.details?.includes("needs their name")) {
    return { ok: false as const, error: { code, message: "اكتبي اسم اللي دفع عن العميل.", field: "payerName" } };
  }
  return fail(code);
}

function toArgs(input: PaymentInput) {
  const details = Object.fromEntries(
    Object.entries(input.methodDetails ?? {}).filter(([, v]) => typeof v === "string" && v.trim() !== ""),
  );
  return {
    p_customer: input.customerId,
    p_amount: input.amount as unknown as number, // text on purpose: PostgREST hands it to numeric as is (D-15)
    p_currency: input.currency,
    p_method: input.method,
    p_method_details: details,
    p_paid_at: input.paidAt ? (hebronLocalToIso(input.paidAt) ?? undefined) : undefined,
    p_allocations: input.receivableId ? [{ receivable_id: input.receivableId, amount: input.amount }] : undefined,
    p_payer:
      input.payer?.kind === "other"
        ? { kind: "other", name: input.payer.name, relation: input.payer.relation ?? null, phone: input.payer.phone ?? null }
        : undefined,
    p_as_credit: input.asCredit ?? false,
    p_note: input.note?.trim() || undefined,
    p_paper_ref: input.paperRef
      ? {
          ledger_id: input.paperRef.ledgerId,
          page: input.paperRef.page,
          line: input.paperRef.line ?? null,
          receipt_no: input.paperRef.receiptNo ?? null,
        }
      : undefined,
  };
}

type DbSummary = {
  payment_id: string | null;
  number: string | null;
  currency: Money["currency"];
  credit: string;
  remaining_before: string;
  remaining_after: string;
  allocations: { receivable_id: string; number: string; amount: string; remaining_after: string }[];
};

function toPreview(d: DbSummary): PaymentPreview {
  const m = (amount: string): Money => ({ amount, currency: d.currency });
  return {
    remainingBefore: m(d.remaining_before),
    remainingAfter: m(d.remaining_after),
    credit: m(d.credit),
    allocations: d.allocations.map((a) => ({
      receivableId: a.receivable_id,
      number: a.number,
      amount: m(a.amount),
      remainingAfter: m(a.remaining_after),
    })),
  };
}

function checkInput(input: PaymentInput) {
  if (!/^\d{1,12}\.\d{2}$/.test(input.amount) || /^0+\.00$/.test(input.amount)) {
    return { ok: false as const, error: { code: "invalid_input" as const, message: "اكتبي المبلغ.", field: "amount" } };
  }
  if (input.paidAt && !hebronLocalToIso(input.paidAt)) {
    return { ok: false as const, error: { code: "invalid_input" as const, message: "التاريخ والوقت مش مفهومين.", field: "paidAt" } };
  }
  // The same limits as the tables (payments, paper_refs), checked here so the summary says so
  // before saving, and the save never ends in "try again".
  const bad = (field: string, message: string) => ({ ok: false as const, error: { code: "invalid_input" as const, message, field } });
  const phone = input.payer?.kind === "other" ? input.payer.phone : null;
  if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) return bad("payerPhone", "رقم موبايل الدافع ناقص أو مش صحيح.");
  const ref = input.paperRef;
  if (ref) {
    if (!Number.isInteger(ref.page) || ref.page < 1 || ref.page > 10000) return bad("page", "رقم الصفحة لازم يكون بين 1 و10000.");
    if (ref.line != null && (!Number.isInteger(ref.line) || ref.line < 1 || ref.line > 1000)) return bad("line", "رقم السطر لازم يكون بين 1 و1000.");
    if (ref.receiptNo && ref.receiptNo.length > 30) return bad("receiptNo", "رقم السند أطول من 30 خانة.");
  }
  return null;
}

/** The summary before saving (5.2): what's left before and after, and how it's split. Saves nothing. */
export async function previewPayment(input: PaymentInput): Promise<ActionResult<PaymentPreview>> {
  await requirePermission("finance");
  const bad = checkInput(input);
  if (bad) return bad;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_payment", { ...toArgs(input), p_preview: true });
  if (error) return fromDb(error);
  return { ok: true, data: toPreview(data as unknown as DbSummary) };
}

/** Save the payment, its splits and its paper receipt together (D-15). Returns its id for the receipt. */
export async function recordPayment(input: PaymentInput): Promise<ActionResult<{ id: string; number: string } & PaymentPreview>> {
  await requirePermission("finance");
  const bad = checkInput(input);
  if (bad) return bad;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_payment", toArgs(input));
  if (error) return fromDb(error);
  const d = data as unknown as DbSummary;
  revalidatePath("/finance");
  revalidatePath(`/customers/${input.customerId}`);
  return { ok: true, data: { id: d.payment_id ?? "", number: d.number ?? "", ...toPreview(d) } };
}

/**
 * A new debt on a customer, by hand: money they owe the office, on top of what they owe already
 * (a receivable without a policy). It shows in their balance, statement and the receivables list
 * as open until it's paid. The database's own rules decide (RLS on finance, column grants, audit).
 */
export async function addDebt(input: DebtInput): Promise<ActionResult<{ id: string; number: string }>> {
  await requirePermission("finance");
  const bad = (field: string, message: string) => ({ ok: false as const, error: { code: "invalid_input" as const, message, field } });
  if (!/^\d{1,12}\.\d{2}$/.test(input.amount) || /^0+\.00$/.test(input.amount)) return bad("amount", "اكتبي المبلغ.");
  if (!["ILS", "JOD", "USD"].includes(input.currency)) return bad("currency", "اختاري العملة.");
  const description = input.description.trim();
  if (description.length < 2 || description.length > 300) return bad("description", "اكتبي على شو الدين (حرفين على الأقل).");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hebron" }).format(new Date());
  const dueOn = input.dueOn || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn) || Number.isNaN(Date.parse(dueOn))) return bad("dueOn", "التاريخ مش مفهوم.");
  const notes = input.notes?.trim() || null;
  if (notes && notes.length > 1000) return bad("notes", "الملاحظات أطول من 1000 حرف.");

  const supabase = await createClient();
  const { data: customer } = await supabase.from("customers").select("id").eq("id", input.customerId).is("archived_at", null).maybeSingle();
  if (!customer) return fail("not_found");
  const { data, error } = await supabase
    .from("receivables")
    .insert({
      customer_id: customer.id,
      description,
      amount: input.amount as unknown as number, // text on purpose: PostgREST hands it to numeric as is (D-15)
      currency: input.currency,
      due_on: dueOn,
      notes,
    })
    .select("id, number")
    .single();
  if (error || !data) {
    if (error?.code === "42501") return fail("forbidden");
    console.error("addDebt failed", { code: error?.code, message: error?.message, details: error?.details });
    return fail("unknown", "ما انحفظ الدين. ممكن يزبط من المحاولة الثانية.");
  }
  revalidatePath("/finance");
  revalidatePath(`/customers/${customer.id}`);
  return { ok: true, data: { id: data.id, number: data.number } };
}

/** The correction (5.4): the payment stays, marked as no longer counting, with the reason. */
export async function reversePayment(paymentId: string, reason: string): Promise<ActionResult<{ id: string }>> {
  await requirePermission("finance_correct");
  if (reason.trim().length < 3) {
    return { ok: false, error: { code: "invalid_input", message: "اكتبي سبب التصحيح.", field: "reason" } };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reverse_payment", { p_payment: paymentId, p_reason: reason.trim() });
  if (error) return fromDb(error);
  revalidatePath("/finance");
  revalidatePath(`/finance/payments/${paymentId}`);
  return { ok: true, data: { id: data } };
}

/**
 * "إغلاق اليوم" (5.5, D-39): what's in your hand for each method and currency. The database
 * computes what you should have and the difference, saves all three once, and never changes them.
 */
export async function closeCashbox(
  date: string,
  counted: CashCount,
  note?: string,
): Promise<ActionResult<{ id: string; expected: CashAmount[]; counted: CashAmount[]; difference: CashAmount[] }>> {
  await requirePermission("finance");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, error: { code: "invalid_input", message: "اليوم مش مفهوم.", field: "date" } };
  }
  for (const byCurrency of Object.values(counted)) {
    for (const amount of Object.values(byCurrency ?? {})) {
      if (!/^\d{1,12}\.\d{2}$/.test(amount ?? "")) {
        return { ok: false, error: { code: "invalid_input", message: "اكتبي المبلغ اللي بإيدك لكل طريقة، ولو صفر." } };
      }
    }
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("close_cashbox", {
    p_date: date,
    p_counted: counted,
    p_note: note?.trim() || undefined,
  });
  if (error) {
    if (error.message === "invalid_input" && error.details?.startsWith("count ")) {
      return { ok: false, error: { code: "invalid_input", message: "اكتبي المبلغ اللي بإيدك لكل طريقة استلمتي فيها، ولو صفر." } };
    }
    if (error.message === "future_date") return fail("future_date", "ما بيصير تسكّري يوم لسا ما إجا.");
    return fromDb(error);
  }
  const d = data as unknown as { id: string; expected: DbAmounts; counted: DbAmounts; difference: DbAmounts };
  revalidatePath("/finance/cashbox");
  return { ok: true, data: { id: d.id, expected: cashAmounts(d.expected), counted: cashAmounts(d.counted), difference: cashAmounts(d.difference) } };
}
