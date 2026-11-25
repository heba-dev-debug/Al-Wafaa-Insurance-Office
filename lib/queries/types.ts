// Shared data shapes (the contract, task 1.16). Copied from docs/DATABASE.md; keep the two in step.

// amount is text from the database ("1250.00") and is never added up in JS (D-15).
export type Money = { amount: string; currency: "ILS" | "JOD" | "USD" };

// Every list returns one page, never all the rows (D-35).
export type Page<T> = { rows: T[]; total: number; page: number; pageSize: number };

export type Permission =
  | "customers"
  | "policies"
  | "licenses"
  | "finance"
  | "finance_correct"
  | "archive"
  | "followup"
  | "reports"
  | "reports_finance"
  | "sensitive"
  | "import"
  | "export"
  | "settings"
  | "staff"
  | "audit";

export type StaffRole = "owner" | "office" | "followup";

export type Viewer =
  | { kind: "guest" }
  | { kind: "staff"; staffId: string; name: string; role: StaffRole; permissions: Permission[] }
  | { kind: "customer"; customerId: string; firstName: string };

export type StaffViewer = Extract<Viewer, { kind: "staff" }>;

// --- Customers (4.1) ---

export type CustomerFilter = "all" | "consent" | "no_consent" | "has_vehicle";
export type CustomerSort = "number" | "name" | "created";

// docsCount, balance and flag (DATABASE.md) join this row when policies (4.6),
// receivables (5.1) and follow-ups (6.2) exist.
export type CustomerRow = {
  id: string;
  number: string; // "C-01842"
  name: string;
  phone: string | null; // "+970599123456", the main one
  area: string | null;
  referral: string | null;
  vehicles: number;
  whatsappConsent: boolean;
  createdAt: string;
};

// "في عميل مشابه" (4.2): why they look like the same person.
export type SimilarCustomer = {
  id: string;
  number: string;
  name: string;
  area: string | null;
  phone: string | null;
  reason: "identity" | "phone" | "name";
};

export type CustomerInput = {
  fullName: string;
  phones: { phone: string; label?: string | null }[]; // the first is the main one
  email?: string | null;
  area?: string | null;
  address?: string | null;
  referralSourceId?: string | null;
  notes?: string | null;
  whatsappConsent: boolean;
  identity?: { type: "national_id" | "passport" | "company" | "other"; number: string } | null; // empty keeps the saved one
};

// For the edit form: what's saved, with the identity number masked (D-28).
export type CustomerForEdit = Omit<CustomerInput, "identity"> & {
  id: string;
  number: string;
  identityLast4: string | null;
  identityType: string | null;
};

export type ReferralSource = { id: string; name: string };

// The customer file (4.3). Policies, licenses, follow-ups and the portal link join it with
// 4.6, 4.9, 6.x and 9.1; the balance comes from getStatementTotals (A, 5.8).
export type CustomerFile = {
  id: string;
  number: string;
  name: string;
  createdAt: string;
  phones: { number: string; label: string | null; isPrimary: boolean }[];
  email: string | null;
  area: string | null;
  address: string | null;
  referral: string | null;
  notes: string | null;
  whatsappConsent: boolean;
  consentAt: string | null;
  identity: { type: string; last4: string } | null; // masked; the full number only via revealIdentity (D-28)
  vehicles: Vehicle[];
  properties: Property[];
  whatsappPhone: string | null; // the first number on WhatsApp, for the header's buttons
  documents: CustomerDoc[]; // expired first (4.3)
  timeline: TimelineItem[]; // the last 20, newest first; RLS decides what's in it
};

/** A policy or license on the customer's file (4.3). */
export type CustomerDoc = {
  kind: "policy" | "vehicle_license" | "personal_license";
  id: string;
  title: string;
  detail: string | null;
  status: "draft" | "active" | "awaiting_renewal";
  expiresOn: string;
  daysLeft: number;
};

/** One line of the customer's timeline (4.3). */
export type TimelineItem =
  | { kind: "payment"; at: string; id: string; ref: string; amount: Money; reversed: boolean; staff: string | null }
  | { kind: "receivable"; at: string; id: string; ref: string; amount: Money; staff: string | null }
  | { kind: "contact"; at: string; outcome: ContactOutcome; staff: string | null }
  | { kind: "whatsapp_message" | "whatsapp_call"; at: string; status: string; staff: string | null }
  | { kind: "policy_new" | "policy_renewed"; at: string; ref: string; type: string; staff: string | null };

export type Vehicle = { id: string; plate: string; make: string | null; model: string | null; year: number | null; chassisNo: string | null };
export type Property = { id: string; kind: string; address: string | null; area: string | null; description: string | null };

// --- Money (A, 5.1-5.4). Amounts are text from the database, never JS numbers (D-15) ---

export type ReceivableStatus = "unpaid" | "partial" | "paid" | "overdue";
export type ReceivableFilter = "open" | "overdue" | "partial" | "unpaid" | "paid" | "all";
export type ReceivableSort = "due" | "remaining" | "number";
export type PaymentMethod = "cash" | "transfer" | "cheque" | "card";

export type ReceivableRow = {
  id: string;
  number: string;
  customer: { id: string; number: string; name: string };
  description: string;
  due: Money;
  paid: Money;
  remaining: Money;
  dueOn: string;
  status: ReceivableStatus;
  overdueDays: number | null;
};

export type FinanceStats = {
  currency: Money["currency"];
  open: Money;
  openCount: number;
  overdue: Money;
  overdueCustomers: number;
  dueThisWeek: Money;
  collectedThisMonth: Money;
  paymentsToday: number;
};

export type OpenReceivable = {
  id: string;
  number: string;
  description: string;
  due: Money;
  remaining: Money;
  dueOn: string;
  status: ReceivableStatus;
  overdueDays: number | null;
};

export type LedgerOption = { id: string; number: number; label: string | null };

export type PaymentInput = {
  customerId: string;
  amount: string; // "700.00", from parseAmountInput
  currency: Money["currency"];
  method: PaymentMethod;
  methodDetails?: { chequeNo?: string; bank?: string; dueOn?: string; reference?: string };
  paidAt?: string | null; // "2026-10-20T11:05", wall-clock time in Palestine; empty = now
  receivableId?: string | null; // one receivable; empty = oldest due first
  payer?: { kind: "customer" } | { kind: "other"; name: string; relation?: string | null; phone?: string | null };
  asCredit?: boolean;
  note?: string | null;
  paperRef?: { ledgerId: string; page: number; line?: number | null; receiptNo?: string | null } | null;
};

/** A debt added by hand to a customer: money they owe the office (a receivable without a policy). */
export type DebtInput = {
  customerId: string;
  amount: string; // "700.00", from MoneyField
  currency: Money["currency"];
  description: string; // what it's for, shown in the statement
  dueOn?: string | null; // "2026-11-25"; empty = today in Palestine
  notes?: string | null;
};

export type PaymentPreview = {
  remainingBefore: Money;
  remainingAfter: Money;
  credit: Money;
  allocations: { receivableId: string; number: string; amount: Money; remainingAfter: Money }[];
};

/** One receivable (a debt on the customer) with everything its page shows. */
export type ReceivableDetail = {
  id: string;
  number: string;
  description: string;
  due: Money;
  paid: Money;
  remaining: Money;
  dueOn: string;
  status: ReceivableStatus;
  overdueDays: number | null;
  notes: string | null;
  customer: { id: string; number: string; name: string };
  policy: { id: string; number: string } | null;
  createdAt: string;
  createdBy: string | null;
  responsible: string | null;
  fromImport: boolean;
  archived: { at: string; by: string | null; reason: string | null } | null;
  paperRef: { ledgerNumber: number; page: number; line: number | null; receiptNo: string | null } | null;
  payments: { paymentId: string; number: string; paidAt: string; amount: Money; reversed: boolean }[];
};

export type PaymentDetail = {
  id: string;
  number: string;
  amount: Money;
  method: PaymentMethod;
  methodDetails: Record<string, string>;
  paidAt: string;
  payer: { kind: "customer" } | { kind: "other"; name: string; relation: string | null; phone: string | null };
  isCredit: boolean;
  note: string | null;
  customer: { id: string; number: string; name: string };
  receivedBy: string | null;
  /** When it was typed into the system and by whom (paidAt is when the money came in). */
  enteredAt: string;
  enteredBy: string | null;
  allocations: { receivableId: string; number: string; description: string; amount: Money; remainingNow: Money }[];
  paperRef: { ledgerNumber: number; ledgerLabel: string | null; page: number; line: number | null; receiptNo: string | null } | null;
  reversal: { reason: string; at: string; by: string | null } | null;
  customerRemaining: Money;
};

// --- Customer statement (A, 5.8) ---

export type StatementKindFilter = "all" | "payments" | "receivables" | "corrections";

export type StatementLine = {
  id: string;
  at: string;
  kind: "receivable" | "payment" | "reversed_payment" | "reversal";
  ref: string; // "R-08102" or "P-28544"
  description: string | null;
  allocations: string | null; // "R-08102، R-08240": the receivables a payment went to
  debit: Money | null; // owed (receivable)
  credit: Money | null; // paid
  balanceAfter: Money | null; // null for a reversed payment (it doesn't count)
  method: PaymentMethod | null;
  methodDetails: Record<string, string> | null;
  payer: { kind: "customer" } | { kind: "other"; name: string; relation: string | null } | null;
  staff: string | null;
  reason: string | null;
  paperRef: { ledgerNumber: number; page: number; line: number | null; receiptNo: string | null } | null;
  paymentId: string | null;
};

export type StatementTotals = {
  currency: Money["currency"];
  due: Money;
  paid: Money;
  remaining: Money;
  credit: Money;
  balance: Money;
  payments: number;
  reversals: number;
  firstPaymentAt: string | null;
  lastPaymentAt: string | null;
};

// --- The day's cashbox (A, 5.5, D-39). Amounts are text, computed by the database ---

/** What was received, a count or a difference: one amount per method and currency. */
export type CashAmount = { method: PaymentMethod; amount: Money };

/** "إغلاق اليوم": what's in hand, { cash: { ILS: "1200.00" } }. */
export type CashCount = Partial<Record<PaymentMethod, Partial<Record<Money["currency"], string>>>>;

export type CashClosing = {
  id: string;
  expected: CashAmount[];
  counted: CashAmount[];
  difference: CashAmount[];
  note: string | null;
  at: string;
  /** A payment was recorded or reversed after closing: today's total no longer matches. */
  changedSince: boolean;
};

export type CashboxStaff = {
  staffId: string;
  name: string;
  isMe: boolean;
  received: (CashAmount & { count: number })[];
  reversed: number;
  closing: CashClosing | null;
};

export type Cashbox = { date: string; isOwner: boolean; staff: CashboxStaff[] };

// --- The archive and ledgers (A, 5.6, D-29) ---

export type LedgerKind = "receipts" | "policies" | "other";

export type Ledger = {
  id: string;
  kind: LedgerKind;
  number: number;
  label: string | null;
  startedOn: string | null;
  endedOn: string | null;
  notes: string | null;
  archived: boolean;
  refs: number;
  lastPage: number | null;
};

export type PaperRefKind = "payment" | "receivable" | "customer" | "policy" | "vehicle_license" | "personal_license";

/** One line of a ledger with the record it points at. customer and amount are null without the permission to see them. */
export type PaperRefRow = {
  id: string;
  ledger: { id: string; kind: LedgerKind; number: number; label: string | null };
  page: number;
  line: number | null;
  receiptNo: string | null;
  entryDate: string | null;
  note: string | null;
  kind: PaperRefKind;
  recordId: string;
  recordRef: string | null; // "P-00012", "R-00003", "C-01842"
  customer: { id: string; number: string; name: string } | null;
  amount: Money | null;
  reversed: boolean;
  /** The page's photo (5.7), when one was uploaded. */
  photoId: string | null;
};

export type LedgerInput = {
  kind: LedgerKind;
  number: number;
  label?: string;
  startedOn?: string;
  endedOn?: string;
  notes?: string;
};

/** A paper line for any record (D-29): exactly one of the links. */
export type PaperRefInput = {
  ledgerId: string;
  page: number;
  line?: number;
  receiptNo?: string;
  entryDate?: string;
  note?: string;
  link: { kind: PaperRefKind; id: string };
};

// --- Attachments (A, 5.7, D-30) ---

/** What a file can hang on: any record, or a ledger page's paper reference (its photo). */
export type DocumentLink = {
  kind: "customer" | "policy" | "vehicle_license" | "personal_license" | "receivable" | "payment" | "paper_ref";
  id: string;
};

export type DocumentItem = {
  id: string;
  fileName: string;
  mime: "image/webp" | "image/jpeg" | "image/png" | "application/pdf";
  sizeBytes: number;
  createdAt: string;
  createdBy: string | null;
};

// --- Staff and permissions (A, 3.5, D-24, D-25) ---

export type StaffMember = {
  id: string;
  username: string;
  name: string;
  phone: string | null;
  email: string | null;
  role: StaffRole;
  extraPermissions: Permission[];
  revokedPermissions: Permission[];
  /** What the role gives, plus extra, minus revoked: computed by the database. */
  permissions: Permission[];
  access: "anywhere" | "office_only";
  mfaRequired: boolean;
  isActive: boolean;
  activated: boolean;
  /** An activation link is waiting, until then. */
  inviteExpiresAt: string | null;
  lastLoginAt: string | null;
};

export type StaffInput = {
  username: string;
  name: string;
  phone?: string; // "+970599123456" (PhoneInput)
  role: StaffRole;
  extraPermissions: Permission[];
  revokedPermissions?: Permission[];
  access: "anywhere" | "office_only";
};

/** The link the person activates their account with, and the WhatsApp message carrying it. */
export type StaffInvite = { staffId: string; link: string; expiresAt: string; whatsappText: string; whatsappUrl: string | null; kind?: "activate" | "reset" };

// --- The audit log (A, 3.6, D-17) ---

export type AuditCategory = "all" | "finance" | "customers" | "policies" | "archive" | "security";
export type AuditAction = "insert" | "update" | "archive" | "reveal" | "export" | "import" | "login";

export type AuditEntry = {
  id: number;
  at: string;
  table: string;
  recordId: string | null;
  action: AuditAction;
  category: Exclude<AuditCategory, "all"> | "other";
  /** Only the fields that changed (an update), or the new row (an insert). Hidden values show as "[hidden]". */
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  staff: { id: string; name: string } | null;
  recordRef: string | null; // "P-00012", "C-01842", a username…
};

// --- Policies (4.6) ---

// D-20: saved by a staff action (draft, awaiting_renewal, renewed, cancelled), or from the date.
export type PolicyState = "active" | "expiring" | "expired" | "awaiting_renewal" | "draft" | "renewed" | "cancelled";
export type PolicyStateFilter = PolicyState | "all" | "live";
export type PolicySort = "expires" | "customer" | "premium";

export type PolicyRow = {
  id: string;
  number: string;
  customer: { id: string; number: string; name: string };
  type: string;
  company: string;
  subject: string | null; // the plate, or the property's address and area
  expiresOn: string;
  premium: Money;
  remaining: Money | null; // null without the finance permission (D-24)
  state: PolicyState;
  daysLeft: number;
};

export type Option = { id: string; name: string };

// --- A new policy (4.7) ---

export type InsuranceSubject = "vehicle" | "property" | "none";
export type PolicyTypeOption = Option & { subject: InsuranceSubject };

/** Everything the new-policy form needs to show its choices. */
export type PolicyFormData = {
  customer: { id: string; number: string; name: string; vehicles: Vehicle[]; properties: Property[] };
  types: PolicyTypeOption[];
  companies: Option[];
  /** Ledgers for "المرجع الورقي"; empty without the archive permission. */
  ledgers: LedgerOption[];
  canAddAssets: boolean;
};

export type PolicyInput = {
  customerId: string;
  typeId: string;
  companyId: string;
  number: string;
  issuedOn?: string | null;
  startsOn: string;
  expiresOn: string;
  sumInsured?: string | null; // "1250.50", never a JS number (D-15)
  premium: string;
  currency: Money["currency"];
  responsibleStaffId?: string | null;
  notes?: string | null;
  vehicleId?: string | null;
  newVehicle?: { plate: string; make?: string | null; model?: string | null; year?: string | null } | null;
  propertyId?: string | null;
  newProperty?: { kind: string; address?: string | null; area?: string | null } | null;
  paperRef?: { ledgerId: string; page: string; line?: string | null; receiptNo?: string | null } | null;
};
// --- The lists in settings (4.10) ---

export type SettingsList = "types" | "companies" | "licenses" | "sources";

/** One entry in a settings list. `group` is the type's subject, the license kind, or the source kind. */
export type SettingsListItem = { id: string; name: string; group: string | null; active: boolean };

// --- One policy (4.8) ---

export type PolicyDetail = {
  id: string;
  number: string;
  state: PolicyState;
  status: Exclude<PolicyState, "expiring" | "expired">;
  daysLeft: number;
  issuedOn: string | null;
  startsOn: string;
  expiresOn: string;
  sumInsured: Money | null;
  premium: Money;
  cancelReason: string | null;
  notes: string | null;
  createdAt: string;
  createdBy: string | null;
  responsible: string | null;
  customer: { id: string; number: string; name: string };
  type: PolicyTypeOption;
  company: Option;
  vehicle: { id: string; plate: string; make: string | null; model: string | null; year: number | null } | null;
  property: { id: string; kind: string; address: string | null; area: string | null } | null;
  /** One line per currency; null without the finance permission (D-24). */
  money: { due: Money; paid: Money; remaining: Money; payments: number }[] | null;
  paperRefs: { ledgerNumber: number; ledgerLabel: string | null; page: number; line: number | null; receiptNo: string | null }[];
  /** The renewal chain, newest first, this one included. */
  chain: { id: string; number: string; startsOn: string; expiresOn: string; premium: Money; status: PolicyDetail["status"]; isThis: boolean }[];
};

// --- Licenses (4.9) ---

export type LicenseKind = "vehicle" | "personal";
export type LicenseStateFilter = PolicyState | "all";

export type LicenseRow = {
  id: string;
  customer: { id: string; number: string; name: string };
  /** The plate (vehicle) or the license type (personal). */
  subject: string;
  /** Make, model and year, or the class. */
  detail: string | null;
  last4: string | null;
  expiresOn: string;
  policy: { id: string; number: string } | null;
  responsible: string | null;
  state: PolicyState;
  daysLeft: number;
};

export type LicenseStats = {
  active: number;
  expiring: number;
  expired: number;
  renewedThisMonth: number;
  vehicleTotal: number;
  personalTotal: number;
};

export type LicenseDetail = {
  id: string;
  kind: LicenseKind;
  state: PolicyState;
  status: Exclude<PolicyState, "expiring" | "expired">;
  daysLeft: number;
  issuedOn: string | null;
  expiresOn: string;
  last4: string | null;
  cancelReason: string | null;
  notes: string | null;
  createdAt: string;
  createdBy: string | null;
  responsible: string | null;
  customer: { id: string; number: string; name: string };
  vehicle: { id: string; plate: string; make: string | null; model: string | null; year: number | null } | null;
  policy: { id: string; number: string } | null;
  type: Option | null;
  category: string | null;
  chain: { id: string; issuedOn: string | null; expiresOn: string; status: LicenseDetail["status"]; isThis: boolean }[];
};

/** What the license form needs for one customer. */
export type LicenseFormData = {
  customer: { id: string; number: string; name: string; vehicles: Vehicle[] };
  /** Live vehicle policies, to link a vehicle license to (optional). */
  policies: { id: string; number: string; vehicleId: string }[];
  personalTypes: Option[];
  canAddAssets: boolean;
};

export type LicenseInput = {
  kind: LicenseKind;
  customerId: string;
  issuedOn?: string | null;
  expiresOn: string;
  number?: string | null;
  notes?: string | null;
  vehicleId?: string | null;
  newVehicle?: { plate: string; make?: string | null; model?: string | null; year?: string | null } | null;
  policyId?: string | null;
  typeId?: string | null;
  category?: string | null;
};

// --- Follow-up: «شغل اليوم» (6.2) ---

export type FollowUpFilter = "all" | "expired" | "no_reply" | "expiring" | "renew" | "escalated";
export type SubjectType = "policy" | "vehicle_license" | "personal_license";
export type ContactOutcome = "will_renew" | "no_answer" | "remind_later" | "renewed_elsewhere" | "declined" | "wrong_number";

export type FollowUpRow = {
  id: string;
  customer: { id: string; number: string; name: string; phone: string | null; whatsappConsent: boolean };
  subject: { type: SubjectType; id: string; kind: string; detail: string | null };
  expiresOn: string;
  daysLeft: number;
  status: "open" | "snoozed" | "escalated";
  priority: number;
  unanswered: number;
  replied: boolean;
  renewalRequested: boolean;
  messagesSent: number;
  lastContact: { at: string; outcome: ContactOutcome } | null;
  assignedTo: { id: string; name: string | null } | null;
  /** Late, or escalated by hand: the manager has it (6.5). */
  managerEscalated: boolean;
};

export type FollowUpStats = {
  dueToday: number;
  dueExpired: number;
  noReply: number;
  expiring: number;
  renew: number;
  escalated: number;
  mine: number;
  expiring7Policies: number;
  expiring7Licenses: number;
};

// --- The call result (6.4) ---

export type NextStep = "default" | "wait_renewal" | "call_again" | "escalate" | "close";

export type FollowUpDetail = FollowUpRow & {
  history: { at: string; kind: string; outcome: ContactOutcome; note: string | null; staff: string | null }[];
};

export type ContactResultInput = {
  followUpId: string;
  outcome: ContactOutcome;
  nextStep: NextStep;
  nextOn?: string | null;
  note?: string | null;
  kind?: "whatsapp_call" | "whatsapp_message" | "phone" | "visit";
};

// --- The Excel import (8.2–8.6, D-31) ---

export type ImportJobStatus = "uploading" | "validating" | "review" | "committing" | "done" | "failed";
export type ImportRowStatus = "pending" | "valid" | "error" | "duplicate" | "conflict" | "excluded" | "imported";
export type ImportIssueLevel = "error" | "conflict" | "duplicate" | "warning";

/** One problem on a row, from the database, in Arabic. */
export type ImportIssue = { field: string | null; level: ImportIssueLevel; message: string; value: string | null };

export type ImportJobRow = {
  id: string;
  fileName: string;
  sheet: string | null;
  status: ImportJobStatus;
  rows: number;
  createdAt: string;
  createdBy: string | null;
  archived: boolean;
};

/** Money as text per currency, like everywhere else (D-15). */
export type ImportMoneyLine = { excel: string; left_out?: string; corrected?: string; system: string; difference: string };

export type ImportResult = {
  ok: boolean;
  at: string;
  counts: {
    read: number;
    imported: number;
    excluded: number;
    rejected: number;
    customers_new: number;
    customers_merged: number;
    vehicles: number;
    policies: number;
    policies_in_system: number;
    excel_rows: number;
    /** The daily update (D-47): rows the same as last time, and customers updated. */
    unchanged?: number;
    updated?: number;
  };
  updates?: { rows: number; increases: number; payments: number; mismatches: { row: number; excel: string; system: string }[] } | null;
  money: Record<string, { due: ImportMoneyLine; paid: ImportMoneyLine; remaining: ImportMoneyLine }>;
};

export type ImportJobDetail = ImportJobRow & {
  fileSize: number;
  mapping: Record<string, string>;
  balanceDate: string | null;
  /** Rows by status, from the database. */
  counts: Partial<Record<ImportRowStatus, number>>;
  /** Rows a person still has to decide on before the commit. */
  waiting: number;
  /** Rows a person chose to leave out, before the commit marks them excluded. */
  skipped: number;
  sums: { rows: number; unreadable_amounts: number; by_currency: Record<string, { due: string; paid: string; remaining: string }> } | null;
  result: ImportResult | null;
  archiveReason: string | null;
  hasMoney: boolean;
};

export type ImportRowFilter = "decide" | "error" | "duplicate" | "valid" | "excluded" | "imported" | "all";

export type ImportRowItem = {
  id: string;
  rowNo: number;
  status: ImportRowStatus;
  resolution: string | null;
  issues: ImportIssue[];
  /** What the row says, field by field (the correction if there is one); identity numbers left out. */
  values: Partial<Record<string, string>>;
  fixed: string[];
  match: { customerId: string; number: string; name: string; reason: string } | null;
  /** The daily update (D-47): the customer an earlier import made, and the money's difference. */
  update: { customerId: string; number: string | null; remaining: string | null; delta: string | null } | null;
  /** The very same row was imported before: left out. */
  unchanged: boolean;
  parsed: { phones: string[]; expiresOn: string | null; due: string | null; paid: string | null; currency: string; idLast4: string | null };
  createdIds: { customer_id?: string; policy_id?: string } | null;
};

// --- The confirmation page /r/[token] (6.6) ---

export type ConfirmAnswer = "received" | "renew";

export type Confirmation =
  | {
      state: "ok";
      firstName: string;
      document: string;
      detail: string | null;
      expiresOn: string;
      daysLeft: number;
      answered: ConfirmAnswer | null;
      office: string;
      officeWhatsapp: string | null;
    }
  | { state: "expired" | "not_found"; office: string | null; officeWhatsapp: string | null };

// --- «التنبيهات والرسائل» (6.7) ---

export type MessageFilter = "all" | "ready" | "sent" | "no_reply" | "renew" | "escalated";

export type MessageRow = {
  id: string;
  scheduledFor: string;
  sentAt: string | null;
  step: string;
  status: string;
  customer: { id: string; name: string };
  document: { kind: string; detail: string | null; expiresOn: string };
  answer: ConfirmAnswer | null;
  task: { id: string | null; status: string | null; replied: boolean; assignedName: string | null };
};

export type MessageStats = { sent: number; ready: number; answered: number; renew: number; escalated: number };

// --- Reminder settings (6.8) ---

export type ReminderStep = { key: string; offset: number; enabled: boolean };

export type ReminderSettings = {
  scheduleId: string;
  steps: ReminderStep[];
  afterEvery: number;
  afterMax: number;
  /** 0 = no messages after expiry (the staff still follow up every day). */
  afterEnabled: boolean;
  sendTime: string; // "09:00"
  escalateAfter: number;
  managerAfterDays: number;
  officeName: string;
  officeWhatsapp: string | null;
  lastRun: { day: string; ranAt: string; reminders: number; tasksOpened: number } | null;
};

export type ReminderSettingsInput = {
  steps: { key: string; enabled: boolean }[];
  afterEnabled: boolean;
  afterEvery: number;
  afterMax: number;
  sendTime: string;
  escalateAfter: number;
  managerAfterDays: number;
  officeWhatsapp: string | null;
};

// --- Quick search (7.1) ---

export type SearchKind = "customer" | "vehicle" | "policy" | "vehicle_license" | "personal_license" | "payment" | "ledger";
export type SearchResult = { kind: SearchKind; id: string; title: string; subtitle: string | null; href: string };

// --- «لوحة الأرقام» (7.3) ---

export type OverviewStats = {
  customers: number;
  policies: { active: number; expired: number; awaitingRenewal: number; within2: number; within7: number; within30: number; renewedMonth: number };
  licenses: { active: number; expired: number; within7: number; within30: number };
  followup: { dueToday: number; escalated: number; toManager: number; renewRequested: number };
  messages: { ready: number };
};

// --- «الوثائق والرخص اللي قرّبت تنتهي» (7.4) ---

export type ExpiringFilter = "soon" | "expired" | "unconfirmed" | "needs_call" | "renewed";

export type ExpiringRow = {
  subject: { type: SubjectType; id: string; kind: string; detail: string | null };
  customer: { id: string; name: string };
  expiresOn: string;
  daysLeft: number;
  status: string;
  answer: ConfirmAnswer | null;
  messagesSent: number;
  replied: boolean;
  task: { id: string; status: string } | null;
  renewal: { on: string; newExpiresOn: string } | null;
};

export type ExpiringStats = Record<ExpiringFilter, number>;

/** The customer's active portal link (9.1, D-27). */
export type PortalLinkState = { sentAt: string; openCount: number; lastOpenedAt: string | null };

/** One document on the portal (9.2): a policy or a license, with its days from the server (D-36). */
export type PortalDoc = {
  kind: "policy" | "vehicle_license" | "personal_license";
  id: string;
  title: string; // "تأمين سيارة شامل"، "رخصة مركبة"
  detail: string | null; // the plate, the area, or the license category
  expiresOn: string;
  daysLeft: number;
  renewRequested: boolean; // «بدي أجدد» already arrived (9.3)
};

/** What /c/[token] gets (9.1, 9.2): only this customer's, and nothing sensitive (D-27). */
export type PortalOpen =
  | {
      state: "ok";
      customerId: string;
      firstName: string;
      office: string;
      officeWhatsapp: string | null;
      documents: PortalDoc[];
      remaining: Money[];
      payments: { paidAt: string; amount: Money; method: PaymentMethod }[];
    }
  | { state: "not_found"; office: string | null; officeWhatsapp: string | null };

/** One side of a merge (4.4). */
export type MergeSide = { id: string; number: string; name: string; archived: boolean };

/** What the merge screen shows before the second click (4.4): both customers and what moves. */
export type MergePreview = {
  keep: MergeSide;
  merge: MergeSide;
  /** Rows per table that move to the one we keep, e.g. { policies: 2, payments: 5 }. */
  moves: Record<string, number>;
};

// --- The bell 🔔 (D-48) ---

export type StaffNotification = {
  id: string;
  forDay: string;
  title: string;
  lines: { text: string; url: string }[];
  read: boolean;
};

// --- Exchange rates (D-49) ---

export type ExchangeRate = {
  currency: "USD" | "JOD";
  /** Shekels for one unit: the office's of today, else the latest bank rate. Null: no rate yet. */
  rate: string | null;
  source: "bank" | "office" | null;
  rateOn: string | null;
  bankRate: string | null;
  bankOn: string | null;
  confirmedToday: boolean;
};
