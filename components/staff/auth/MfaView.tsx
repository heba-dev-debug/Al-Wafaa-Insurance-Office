"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/Button";
import { Field, inputClass } from "@/components/Field";
// Swap for "@/lib/actions/auth" when two-step sign-in is ready (3.2).
import { verifyMfa } from "@/lib/mocks/auth";

const toLatinDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/** The 6-digit code from the authenticator app (D-26). It sends itself once all 6 are in. */
export function MfaView() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastSent = useRef<string | null>(null);

  async function send(value: string) {
    if (value.length !== 6) {
      setError("الرمز 6 أرقام.");
      return;
    }
    lastSent.current = value;
    setPending(true);
    setError(null);
    const result = await verifyMfa(value);
    if (result.ok) {
      router.push(result.data.next);
      return;
    }
    setPending(false);
    setError(result.error.message);
    setCode("");
  }

  function onChange(raw: string) {
    const digits = toLatinDigits(raw).replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    setError(null);
    if (digits.length === 6 && digits !== lastSent.current && !pending) send(digits);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(code);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-[18px]">
      <Link href="/login" className="inline-flex min-h-11 items-center gap-1.5 self-start text-[13.5px] font-medium text-ink-2 hover:underline">
        <ArrowRight className="size-4" aria-hidden="true" />
        رجوع لتسجيل الدخول
      </Link>
      <div>
        <h1 className="text-xl font-semibold text-ink">التحقق بخطوتين</h1>
        <p className="mt-1.5 text-[13.5px] text-muted">الرمز من تطبيق المصادقة على التلفون (مثل Google Authenticator).</p>
      </div>

      <Field label="رمز التحقق" error={error} hint="6 أرقام، وبيتغيّر كل 30 ثانية">
        {(aria) => (
          <input
            {...aria}
            name="code"
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            dir="ltr"
            maxLength={12}
            value={code}
            onChange={(e) => onChange(e.target.value)}
            className={`${inputClass} num min-h-14 text-center text-[26px] font-semibold tracking-[0.5em]`}
          />
        )}
      </Field>

      <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري التحقق…" className="min-h-[50px] w-full text-md">
        تأكيد
      </Button>

    </form>
  );
}
