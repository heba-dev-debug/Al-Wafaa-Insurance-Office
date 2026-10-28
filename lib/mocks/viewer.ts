import type { Permission, StaffRole, StaffViewer } from "@/lib/queries/types";

// Temporary stand-in for getViewer() until the real sign-in lands (A, task 3.3).
// The role defaults here are a guess for the mock only; the real ones live in the database (1.1).
const ROLE_PERMISSIONS: Record<StaffRole, Permission[]> = {
  owner: [
    "customers", "policies", "licenses", "finance", "finance_correct", "archive", "followup",
    "reports", "reports_finance", "sensitive", "import", "export", "settings", "staff", "audit",
  ],
  office: ["customers", "policies", "licenses", "finance", "archive", "followup", "reports", "export"],
  followup: ["followup"],
};

const ROLE_NAMES: Record<StaffRole, string> = {
  owner: "سمر",
  office: "ليلى",
  followup: "رامي",
};

export function getMockViewer(role: StaffRole = "owner"): StaffViewer {
  return {
    kind: "staff",
    staffId: `mock-${role}`,
    name: ROLE_NAMES[role],
    role,
    permissions: ROLE_PERMISSIONS[role],
  };
}

// Mock counts for the badges in the shell (task 6.2 and 6.7 replace them).
export const MOCK_SHELL_COUNTS = { today: 31, assignedToMe: 9 };
