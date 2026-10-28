"use client";

import { RotateCcw } from "lucide-react";
import { Button, ButtonLink } from "@/components/Button";
import { ErrorDetails } from "@/components/ErrorDetails";
import { StatusPage } from "@/components/StatusPage";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <StatusPage
      title="صار خطأ"
      text="ممكن يزبط من المحاولة الثانية."
      actions={
        <>
          <Button variant="primary" icon={<RotateCcw className="size-4" aria-hidden="true" />} onClick={() => retry()}>
            محاولة ثانية
          </Button>
          <ButtonLink href="/today">شغل اليوم</ButtonLink>
        </>
      }
    >
      <ErrorDetails error={error} />
    </StatusPage>
  );
}
