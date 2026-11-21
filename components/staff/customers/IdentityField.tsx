"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import { revealIdentity } from "@/lib/actions/customers";
import type { ActionResult } from "@/lib/actions/types";

const SHOW_FOR_MS = 30_000;

/**
 * "•••••• 5678" with an eye button (D-28). The full number comes from the server only for staff
 * with the sensitive permission, every reveal is logged there, and it hides again after 30 seconds.
 */
export function IdentityField({
  customerId,
  last4,
  canReveal,
  reveal: revealAction,
  label = "رقم الهوية",
}: {
  customerId?: string;
  last4: string;
  canReveal: boolean;
  /** Another number to reveal (a license, 4.9); a server action bound to its record. */
  reveal?: () => Promise<ActionResult<{ number: string }>>;
  /** What the number is, for the buttons' names ("رقم الرخصة"). */
  label?: string;
}) {
  const [number, setNumber] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!number) return;
    const timer = setTimeout(() => setNumber(null), SHOW_FOR_MS);
    return () => clearTimeout(timer);
  }, [number]);

  async function reveal() {
    setPending(true);
    setError(null);
    const res = revealAction ? await revealAction() : await revealIdentity(customerId ?? "");
    setPending(false);
    if (res.ok) setNumber(res.data.number);
    else setError(res.error.message);
  }

  return (
    <div>
      <div className="flex items-center gap-2">
        <span className="num text-[14.5px] font-medium">{number ?? `•••••• ${last4}`}</span>
        {canReveal &&
          (number ? (
            <button
              type="button"
              onClick={() => setNumber(null)}
              aria-label={`إخفاء ${label}`}
              className="flex size-9 items-center justify-center rounded-small text-heading-2 hover:bg-table-head"
            >
              <Eye className="size-[18px]" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={reveal}
              disabled={pending}
              aria-label={`إظهار ${label}`}
              className="flex size-9 items-center justify-center rounded-small text-heading-2 hover:bg-table-head"
            >
              {pending ? (
                <LoaderCircle className="size-[18px] animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <EyeOff className="size-[18px]" aria-hidden="true" />
              )}
            </button>
          ))}
      </div>
      <p className="text-[12.5px] text-muted" aria-live="polite">
        {error ?? (number ? "بيختفي بعد 30 ثانية. الإظهار انسجّل باسمك." : null)}
      </p>
    </div>
  );
}
