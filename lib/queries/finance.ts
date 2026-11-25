import "server-only";

import { createClient } from "@/lib/supabase/server";
import { cashAmounts, type DbAmounts } from "@/lib/cash";
import { requirePermission } from "@/lib/queries/session";
import type {
  Cashbox,
  FinanceStats,
  LedgerOption,
  Money,
  OpenReceivable,
  Page,
  PaymentDetail,
  ReceivableDetail,
  PaymentMethod,
  ReceivableFilter,
  ReceivableRow,
  ReceivableSort,
  ReceivableStatus,
  StatementKindFilter,
  StatementLine,
  StatementTotals,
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
  entered_at: string;
  entered_by: string | null;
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
    enteredAt: d.entered_at,
    enteredBy: d.entered_by,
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

type DbReceivableDetail = {
  id: string;
  number: string;
  description: string;
  amount: string;
  currency: Money["currency"];
  due_on: string;
  notes: string | null;
  paid: string;
  remaining: string;
  status: ReceivableStatus;
  overdue_days: number | null;
  customer: { id: string; number: string; name: string };
  policy: { id: string; number: string } | null;
  created_at: string;
  created_by: string | null;
  responsible: string | null;
  from_import: boolean;
  archived: { at: string; by: string | null; reason: string | null } | null;
  paper_ref: { ledger_number: number; page: number; line: number | null; receipt_no: string | null } | null;
  payments: { payment_id: string; number: string; paid_at: string; amount: string; reversed: boolean }[];
};

/** One receivable with its notes, who added it, and the payments on it, or null. */
export async function getReceivable(id: string): Promise<ReceivableDetail | null> {
  await requirePermission("finance");
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("receivable_detail", { p_receivable: id });
  if (error) throw new Error(`receivable_detail: ${error.message}`);
  const d = data as DbReceivableDetail | null;
  if (!d) return null;
  return {
    id: d.id,
    number: d.number,
    description: d.description,
    due: money(d.amount, d.currency),
    paid: money(d.paid, d.currency),
    remaining: money(d.remaining, d.currency),
    dueOn: d.due_on,
    status: d.status,
    overdueDays: d.overdue_days,
    notes: d.notes,
    customer: d.customer,
    policy: d.policy,
    createdAt: d.created_at,
    createdBy: d.created_by,
    responsible: d.responsible,
    fromImport: d.from_import,
    archived: d.archived,
    paperRef: d.paper_ref
      ? { ledgerNumber: d.paper_ref.ledger_number, page: d.paper_ref.page, line: d.paper_ref.line, receiptNo: d.paper_ref.receipt_no }
      : null,
    payments: d.payments.map((p) => ({
      paymentId: p.payment_id,
      number: p.number,
      paidAt: p.paid_at,
      amount: money(p.amount, d.currency),
      reversed: p.reversed,
    })),
  };
}

type DbPaperRef = { ledger_number: number; page: number; line: number | null; receipt_no: string | null } | null;

/** One page of a customer's statement (5.8): oldest first, the balance after each line from the database. */
export async function getCustomerStatement(
  customerId: string,
  params: { kind?: StatementKindFilter; from?: string; to?: string; method?: PaymentMethod; page?: number },
): Promise<Page<StatementLine>> {
  await requirePermission("finance");
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const pageSize = 100;
  if (!UUID.test(customerId)) return { rows: [], total: 0, page, pageSize };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_statement", {
    p_customer: customerId,
    p_kind: params.kind ?? "all",
    p_from: params.from || undefined,
    p_to: params.to || undefined,
    p_method: params.method || undefined,
    p_page: page,
    p_page_size: pageSize,
  });
  if (error) throw new Error(`customer_statement: ${error.message}`);
  return {
    rows: data.map((r) => {
      const ref = r.paper_ref as DbPaperRef;
      return {
        id: r.id,
        at: r.at,
        kind: r.kind as StatementLine["kind"],
        ref: r.ref,
        description: r.description,
        allocations: r.allocations,
        debit: r.debit ? money(r.debit, r.currency) : null,
        credit: r.credit ? money(r.credit, r.currency) : null,
        balanceAfter: r.balance_after ? money(r.balance_after, r.currency) : null,
        method: (r.method as PaymentMethod | null) ?? null,
        methodDetails: (r.method_details as Record<string, string> | null) ?? null,
        payer: !r.payer_kind
          ? null
          : r.payer_kind === "other"
            ? { kind: "other", name: r.payer_name ?? "", relation: r.payer_relation }
            : { kind: "customer" },
        staff: r.staff_name,
        reason: r.reason,
        paperRef: ref ? { ledgerNumber: ref.ledger_number, page: ref.page, line: ref.line, receiptNo: ref.receipt_no } : null,
        paymentId: r.payment_id,
      };
    }),
    total: data.length ? Number(data[0].total) : 0,
    page,
    pageSize,
  };
}

/** The statement's numbers, one row per currency the customer has used. */
export async function getStatementTotals(customerId: string): Promise<StatementTotals[]> {
  await requirePermission("finance");
  if (!UUID.test(customerId)) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_statement_totals", { p_customer: customerId });
  if (error) throw new Error(`customer_statement_totals: ${error.message}`);
  return data.map((t) => ({
    currency: t.currency as Money["currency"],
    due: money(t.due, t.currency),
    paid: money(t.paid, t.currency),
    remaining: money(t.remaining, t.currency),
    credit: money(t.credit, t.currency),
    balance: money(t.balance, t.currency),
    payments: Number(t.payments),
    reversals: Number(t.reversals),
    firstPaymentAt: t.first_payment_at,
    lastPaymentAt: t.last_payment_at,
  }));
}

// --- The day's cashbox (5.5, D-39) ---

type DbCashbox = {
  date: string;
  is_owner: boolean;
  staff: {
    staff_id: string;
    name: string;
    lines: { method: PaymentMethod; currency: string; amount: string; count: number }[];
    reversed: number;
    closing: {
      id: string;
      expected: DbAmounts;
      counted: DbAmounts;
      difference: DbAmounts;
      note: string | null;
      at: string;
      changed_since: boolean;
    } | null;
  }[];
};

/**
 * A day's cashbox: what each staff member received, by method and currency, and the closing.
 * Yourself, or (the manager) one staff member or everyone who received that day.
 * Throws "forbidden" or "future_date" from the database for a day or person you can't see.
 */
export async function getCashbox(params: { date?: string; staffId?: string } = {}): Promise<Cashbox> {
  const viewer = await requirePermission("finance");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cashbox", {
    p_date: params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : undefined,
    p_staff: params.staffId && UUID.test(params.staffId) ? params.staffId : undefined,
  });
  if (error) throw new Error(`cashbox: ${error.message}`);
  const d = data as unknown as DbCashbox;
  return {
    date: d.date,
    isOwner: d.is_owner,
    staff: d.staff.map((s) => ({
      staffId: s.staff_id,
      name: s.name,
      isMe: s.staff_id === viewer.staffId,
      received: s.lines.map((l) => ({ method: l.method, amount: money(l.amount, l.currency), count: Number(l.count) })),
      reversed: Number(s.reversed),
      closing: s.closing && {
        id: s.closing.id,
        expected: cashAmounts(s.closing.expected),
        counted: cashAmounts(s.closing.counted),
        difference: cashAmounts(s.closing.difference),
        note: s.closing.note,
        at: s.closing.at,
        changedSince: s.closing.changed_since,
      },
    })),
  };
}
