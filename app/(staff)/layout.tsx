import { StaffShell } from "@/components/StaffShell";
import { MOCK_SHELL_COUNTS, getMockViewer } from "@/lib/mocks/viewer";

// Until sign-in exists (3.3), every staff screen runs as a mock owner.
export default function StaffLayout({ children }: LayoutProps<"/">) {
  const viewer = getMockViewer("owner");
  return (
    <StaffShell viewer={viewer} counts={MOCK_SHELL_COUNTS}>
      {children}
    </StaffShell>
  );
}
