import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/queries/session";
import type {
  FinanceStats,
  LedgerOption,
  Money,
  OpenReceivable,
  Page,
  PaymentDetail,
  ReceivableFilter,
  ReceivableRow,
  ReceivableSort,
  ReceivableStatus,
} from "@/lib/queries/types";

// Money: reading (A, 5.1-5.4). Writing is in lib/actions/finance.ts. Every amount stays text.

export const RECEIVABLE_FILTERS: ReceivableFilter[] = ["open", "overdue", "partial", "unpaid", "paid", "all"];
export const RECEIVABLE_SORTS: ReceivableSort[] = ["due", "remaining", "number"];
const PAGE_SIZE = 50; // D-35

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const money = (amount: string, currency: string): Money => ({ amount, currency: currency as Money["currency"] });

/** One page of receivables. Search, filters and sorting run in the database (receivable_list). */
export async function getReceivables(params: {
  q?: string;
  filter?: ReceivableFilter;
  sort?: ReceivableSort;
  page?: number;
}): Promise<Page<ReceivableRow>> {
  await requirePermission("finance");
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("receivable_list", {
    p_q: params.q?.trim() || undefined,
    p_filter: params.filter ?? "open",
    p_sort: params.sort ?? "due",
    p_page: page,
    p_page_size: PAGE_SIZE,
  });
  if (error) throw new Error(`receivable_list: ${error.message}`);

  return {
    rows: data.map((r) => ({
      id: r.id,
      number: r.number,
      customer: { id: r.customer_id, number: r.customer_number, name: r.customer_name },
      description: r.description,
      due: money(r.amount, r.currency),
      paid: money(r.paid, r.currency),
      remaining: money(r.remaining, r.currency),
      dueOn: r.due_on,
      status: r.status as ReceivableStatus,
      overdueDays: r.overdue_days,
    })),
    total: data.length ? Number(data[0].total) : 0,
    page,
    pageSize: PAGE_SIZE,
  };
}

/** The numbers above the list, one per currency in use. */
export async function getFinanceStats(): Promise<FinanceStats[]> {
  await requirePermission("finance");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("finance_stats");
  if (error) throw new Error(`finance_stats: ${error.message}`);
  return data.map((s) => ({
    currency: s.currency as Money["currency"],
    open: money(s.open_total, s.currency),
    openCount: Number(s.open_count),
    overdue: money(s.overdue_total, s.currency),
    overdueCustomers: Number(s.overdue_customers),
    dueThisWeek: money(s.due_week_total, s.currency),
    collectedThisMonth: money(s.collected_month, s.currency),
    paymentsToday: Number(s.payments_today),
  }));
}

/** A customer's receivables with something left, oldest due first (the payment form). */
export async function getOpenReceivables(customerId: string): Promise<OpenReceivable[]> {
  await requirePermission("finance");
  if (!UUID.test(customerId)) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_open_receivables", { p_customer: customerId });
  if (error) throw new Error(`customer_open_receivables: ${error.message}`);
  return data.map((r) => ({
    id: r.id,
    number: r.number,
    description: r.description,
    due: money(r.amount, r.currency),
    remaining: money(r.remaining, r.currency),
    dueOn: r.due_on,
    status: r.status as ReceivableStatus,
    overdueDays: r.overdue_days,
  }));
}

/** The customer at the top of the payment form, or null. */
export async function getPaymentCustomer(customerId: string): Promise<{ id: string; number: string; name: string } | null> {
  await requirePermission("finance");
  if (!UUID.test(customerId)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("customers")
    .select("id, number, full_name")
    .eq("id", customerId)
    .is("archived_at", null)
    .maybeSingle();
  return data ? { id: data.id, number: data.number, name: data.full_name } : null;
}

/** Receipt ledgers still in use, for "المرجع الورقي". Empty without the archive permission (RLS). */
export async function getReceiptLedgers(): Promise<LedgerOption[]> {
  await requirePermission("finance");
  const supabase = await createClient();
  const { data } = await supabase
    .from("ledgers")
    .select("id, number, label")
    .eq("kind", "receipts")
    .is("archived_at", null)
    .order("number", { ascending: false });
  return data ?? [];
}

type DbPaymentDetail = {
  id: string;
  number: string;
  amount: string;
  currency: string;
  method: PaymentDetail["method"];
  method_details: Record<string, string>;
  paid_at: string;
  payer_kind: "customer" | "other";
  payer_name: string | null;
  payer_relation: string | null;
  payer_phone: string | null;
  is_credit: boolean;
  note: string | null;
  customer: { id: string; number: string; name: string };
  received_by: string | null;
  allocations: { receivable_id: string; number: string; description: string; amount: string; remaining_now: string }[];
  paper_ref: { ledger_number: number; ledger_label: string | null; page: number; line: number | null; receipt_no: string | null } | null;
  reversal: { reason: string; at: string; by: string | null } | null;
  customer_remaining: string | null;
};

/** One payment with everything its receipt shows (5.3), or null. */
export async function getPayment(id: string): Promise<PaymentDetail | null> {
  await requirePermission("finance");
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("payment_detail", { p_payment: id });
  if (error) throw new Error(`payment_detail: ${error.message}`);
  const d = data as DbPaymentDetail | null;
  if (!d) return null;
  return {
    id: d.id,
    number: d.number,
    amount: money(d.amount, d.currency),
    method: d.method,
    methodDetails: d.method_details ?? {},
    paidAt: d.paid_at,
    payer:
      d.payer_kind === "other"
        ? { kind: "other", name: d.payer_name ?? "", relation: d.payer_relation, phone: d.payer_phone }
        : { kind: "customer" },
    isCredit: d.is_credit,
    note: d.note,
    customer: d.customer,
    receivedBy: d.received_by,
    allocations: d.allocations.map((a) => ({
      receivableId: a.receivable_id,
      number: a.number,
      description: a.description,
      amount: money(a.amount, d.currency),
      remainingNow: money(a.remaining_now, d.currency),
    })),
    paperRef: d.paper_ref
      ? {
          ledgerNumber: d.paper_ref.ledger_number,
          ledgerLabel: d.paper_ref.ledger_label,
          page: d.paper_ref.page,
          line: d.paper_ref.line,
          receiptNo: d.paper_ref.receipt_no,
        }
      : null,
    reversal: d.reversal,
    customerRemaining: money(d.customer_remaining ?? "0.00", d.currency),
  };
}
