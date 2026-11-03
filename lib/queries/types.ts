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
