"use client";

import { useEffect } from "react";
import { missingEnvFrom } from "@/lib/env";

/**
 * The part of an error page that depends on the error: a missing setting gets its own
 * explanation; anything else shows the reference number (digest) for the server logs.
 * The error's own text is never shown: it may hold details staff shouldn't see.
 */
export function ErrorDetails({ error }: { error: unknown }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const missing = missingEnvFrom(error);
  if (missing) {
    return (
      <div dir="ltr" className="w-full rounded-[12px] border border-note-warn-border bg-note-warn-bg p-4 text-start text-sm text-note-warn-text">
        <p className="font-semibold">Missing setting: {missing}</p>
        <p className="mt-1">
          Copy <code>.env.example</code> to <code>.env.local</code>, fill it from the shared vault (docs/ACCOUNTS.md), then
          restart <code>npm run dev</code>.
        </p>
      </div>
    );
  }

  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";
  if (!digest) return null;
  return (
    <p className="text-[12.5px] text-muted">
      إذا ضل الخطأ، هاد رقمه للدعم: <span className="num select-all">{digest}</span>
    </p>
  );
}
