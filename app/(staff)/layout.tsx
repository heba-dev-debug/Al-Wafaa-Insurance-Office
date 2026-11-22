import { Suspense, type ReactNode } from "react";
import { StaffShell } from "@/components/StaffShell";
import { getShellCounts } from "@/lib/queries/followup";
import { getUnreadCount } from "@/lib/queries/notifications";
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
  // Today's follow-up list and what's assigned to me (6.2).
  const [counts, unread] = await Promise.all([getShellCounts(viewer), getUnreadCount()]);
  return (
    <StaffShell viewer={viewer} counts={{ ...counts, unread }}>
      {children}
    </StaffShell>
  );
}
