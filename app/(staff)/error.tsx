"use client";

import { RotateCcw } from "lucide-react";
import { Button } from "@/components/Button";
import { ErrorDetails } from "@/components/ErrorDetails";
import { StatusCard } from "@/components/StatusPage";

// An error inside a staff screen keeps the menu, so moving to another screen still works.
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <StatusCard
      title="هاي الشاشة ما فتحت"
      text="صار خطأ وإحنا بنجيب البيانات. باقي الشاشات شغّالة من القائمة."
      actions={
        <Button variant="primary" icon={<RotateCcw className="size-4" aria-hidden="true" />} onClick={() => retry()}>
          محاولة ثانية
        </Button>
      }
    >
      <ErrorDetails error={error} />
    </StatusCard>
  );
}
