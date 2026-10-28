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
