"use client";

import { useId, useState, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { Button, type ButtonVariant } from "@/components/Button";

export type ConfirmResult = { ok: true } | { ok: false; message: string };

/**
 * Confirm on the page itself with a second click, never confirm() (BUILD.md, lessons).
 * For cancelling, financial corrections and archiving, pass `requireReason`: the reason is
 * required and goes to the server with the action.
 */
export function ConfirmInline({
  label,
  confirmLabel,
  warning,
  requireReason = false,
  reasonLabel = "السبب",
  variant = "danger",
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  warning: ReactNode;
  requireReason?: boolean;
  reasonLabel?: string;
  variant?: ButtonVariant;
  onConfirm: (reason: string) => Promise<ConfirmResult | void> | ConfirmResult | void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  if (!open) {
    return (
      <Button variant={variant} onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }

  const missingReason = requireReason && reason.trim().length === 0;

  async function confirm() {
    if (missingReason) {
      setError("السبب لازم ينكتب.");
      return;
    }
    setPending(true);
    setError(null);
    const result = await onConfirm(reason.trim());
    setPending(false);
    if (result && !result.ok) setError(result.message);
    else {
      setOpen(false);
      setReason("");
    }
  }

  return (
    <div
      role="group"
      aria-labelledby={`${id}-warning`}
      className="flex w-full max-w-md flex-col gap-3 rounded-[12px] border border-note-warn-border bg-note-warn-bg p-4 text-note-warn-text"
    >
      <p id={`${id}-warning`} className="flex items-start gap-2.5 text-base">
        <TriangleAlert className="mt-0.5 size-[18px] shrink-0" strokeWidth={1.7} aria-hidden="true" />
        <span>{warning}</span>
      </p>
      {requireReason && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-reason`} className="text-[13.5px] font-medium text-text">
            {reasonLabel} <span className="text-danger">*</span>
          </label>
          <textarea
            id={`${id}-reason`}
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={error && missingReason ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            className="min-h-[72px] rounded-control border border-field-border bg-card px-3.5 py-3 text-[14.5px] text-text focus:outline-2 focus:outline-offset-1 focus:outline-gold"
          />
        </div>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant={variant} pending={pending} onClick={confirm} autoFocus={!requireReason}>
          {confirmLabel}
        </Button>
        <Button
          disabled={pending}
          onClick={() => {
            setOpen(false);
            setReason("");
            setError(null);
          }}
        >
          إلغاء
        </Button>
      </div>
    </div>
  );
}
