"use client";

import { useState } from "react";
import { CircleCheck, LoaderCircle, RefreshCw } from "lucide-react";
import { requestRenewal } from "@/lib/actions/portal";
import type { PortalDoc } from "@/lib/queries/types";

// «بدي أجدد» on an expired or near document (9.3). One press: the office gets it on today's list
// and calls back. After that it says the request arrived (and the page remembers it).

export function RenewButton({ token, doc }: { token: string; doc: PortalDoc }) {
  const [done, setDone] = useState(doc.renewRequested);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (done) {
    return (
      <p className="mt-3 flex items-center gap-2 rounded-control bg-ok-bg px-3 py-2.5 text-ok" role="status">
        <CircleCheck className="size-5 shrink-0" aria-hidden="true" />
        وصل طلب التجديد، والمكتب رح يتواصل معك.
      </p>
    );
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          setError(null);
          setPending(true);
          const res = await requestRenewal(token, doc.kind, doc.id);
          setPending(false);
          if (res.ok) setDone(true);
          else setError(res.error.message);
        }}
        className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control bg-ok px-4 font-medium text-white disabled:opacity-70"
      >
        {pending ? <LoaderCircle className="size-5 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-5" aria-hidden="true" />}
        بدي أجدد
      </button>
      {error && (
        <p className="mt-2 text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
