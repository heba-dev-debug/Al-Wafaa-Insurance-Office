import type { Metadata } from "next";
import { ButtonLink } from "@/components/Button";
import { StatusCard } from "@/components/StatusPage";

export const metadata: Metadata = { title: "ما عندك صلاحية · مكتب الوفاء" };

// Where requirePermission() sends someone who opened a page their role doesn't include (D-24).
export default function Page() {
  return (
    <StatusCard
      title="ما عندك صلاحية لهالصفحة"
      text="هاي الصفحة لأدوار ثانية. إذا لازمتك لشغلك، اطلب من المدير يضيفلك الصلاحية."
      actions={
        <ButtonLink href="/today" variant="primary">
          شغل اليوم
        </ButtonLink>
      }
    />
  );
}
