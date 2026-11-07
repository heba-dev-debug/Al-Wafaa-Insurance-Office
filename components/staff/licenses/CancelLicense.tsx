"use client";

import { useRouter } from "next/navigation";
import { ConfirmInline } from "@/components/ConfirmInline";
import { cancelLicense } from "@/lib/actions/licenses";
import type { LicenseKind } from "@/lib/queries/types";

/** "إلغاء الرخصة" with the reason required (D-20). */
export function CancelLicense({ kind, licenseId }: { kind: LicenseKind; licenseId: string }) {
  const router = useRouter();
  return (
    <ConfirmInline
      label="إلغاء الرخصة"
      confirmLabel="ألغي الرخصة"
      variant="danger"
      requireReason
      reasonLabel="سبب الإلغاء"
      warning="الإلغاء نهائي، وتنبيهاتها بتوقف."
      onConfirm={async (reason) => {
        const res = await cancelLicense(kind, licenseId, reason);
        if (!res.ok) return { ok: false, message: res.error.message };
        router.refresh();
        return { ok: true };
      }}
    />
  );
}
