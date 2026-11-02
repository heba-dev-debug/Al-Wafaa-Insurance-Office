import { Suspense, type ReactNode } from "react";
import { StaffShell } from "@/components/StaffShell";
import { MOCK_SHELL_COUNTS } from "@/lib/mocks/viewer";
import { requireStaff } from "@/lib/queries/session";

// Every staff screen: the signed-in staff member, or the right sign-in step (3.3).
// The session is read per request, so it sits behind <Suspense> (Cache Components).
export default function StaffLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
      <SignedIn>{children}</SignedIn>
    </Suspense>
  );
}

async function SignedIn({ children }: { children: ReactNode }) {
  const viewer = await requireStaff();
  // The badge counts stay mock until "شغل اليوم" (6.2) and the messages (6.7) exist.
  return (
    <StaffShell viewer={viewer} counts={MOCK_SHELL_COUNTS}>
      {children}
    </StaffShell>
  );
}
