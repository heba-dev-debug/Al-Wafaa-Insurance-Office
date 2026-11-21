"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle, MessageCircle, Phone } from "lucide-react";
import { markWhatsappSent, startWhatsapp } from "@/lib/actions/followup";

// «مكالمة» and «رسالة» on WhatsApp (6.3, D-22). The press logs the attempt, then opens wa.me: a
// message comes written (name, document, date, and the confirmation link), a call opens the
// chat for the call icon. The new tab is opened by the press itself, so browsers don't block it.
// After a message: «انبعتت؟», which counts it for the follow-up.

const iconButton =
  "flex size-10 items-center justify-center rounded-control border border-field-border bg-card text-heading-2 hover:bg-table-head disabled:cursor-not-allowed disabled:opacity-50";

export function WhatsAppButtons({ followUpId, canMessage, hasPhone }: { followUpId: string; canMessage: boolean; hasPhone: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState<"message" | "call" | null>(null);
  const [sentAttempt, setSentAttempt] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open(kind: "message" | "call") {
    setError(null);
    // Open the tab now, while the browser still counts it as the press; fill it in after.
    const tab = window.open("about:blank", "_blank");
    setPending(kind);
    const res = await startWhatsapp(followUpId, kind);
    setPending(null);
    if (!res.ok) {
      tab?.close();
      setError(res.error.message);
      return;
    }
    if (tab) {
      tab.opener = null;
      tab.location.href = res.data.url;
    } else {
      window.location.href = res.data.url;
    }
    if (kind === "message") setSentAttempt(res.data.attemptId);
    router.refresh();
  }

  async function confirmSent() {
    if (!sentAttempt) return;
    const res = await markWhatsappSent(sentAttempt);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setSentAttempt(null);
    setDone(true);
    router.refresh();
  }

  if (!hasPhone) return <span className="text-[12.5px] text-muted">ما في رقم</span>;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => open("call")} disabled={pending !== null} className={iconButton} aria-label="مكالمة واتساب" title="مكالمة واتساب">
          {pending === "call" ? <LoaderCircle className="size-[18px] animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Phone className="size-[18px]" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => open("message")}
          disabled={pending !== null || !canMessage}
          className={iconButton}
          aria-label="رسالة واتساب"
          title={canMessage ? "رسالة واتساب" : "العميل ما وافق على رسائل واتساب"}
        >
          {pending === "message" ? (
            <LoaderCircle className="size-[18px] animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            <MessageCircle className="size-[18px] text-ok" aria-hidden="true" />
          )}
        </button>
        {sentAttempt && (
          <button type="button" onClick={confirmSent} className="inline-flex min-h-control-sm items-center gap-1 rounded-small border border-ok/30 bg-ok-bg px-3 text-sm font-medium text-ok">
            <Check className="size-4" aria-hidden="true" />
            انبعتت
          </button>
        )}
        {done && <span className="text-[12.5px] text-ok">انسجّلت ✓</span>}
      </div>
      <p className="text-[12.5px] text-danger" aria-live="polite">
        {error}
      </p>
    </div>
  );
}
